import { registerAc3Decoder } from "@mediabunny/ac3";
import { registerDtsDecoder } from "@mediabunny/dts";
import {
	Conversion,
	EncodedPacketSink,
	Input,
	MATROSKA,
	MP4,
	Mp4OutputFormat,
	StreamTarget,
	UrlSource,
} from "mediabunny";
import { m } from "#lib/i18n/index.js";
import { playerLog } from "#lib/player/debug-log.js";
import { directSource, sourceFetch } from "#lib/player/direct-source.js";
import type { AudioTrackOption } from "#lib/player/media.js";
import { MkvTextTracks } from "#lib/player/mkv-text-tracks.js";
import * as mse from "#lib/player/mse.js";
import { SteadyAudioOutput } from "#lib/player/steady-audio.js";
import {
	audioTrackLabel,
	bufferedAhead,
	evictable,
	mergedInto,
	nextRangeStart,
	rangeAt,
	seekRestart,
	timeRanges,
} from "#lib/player/transmux.js";
import {
	type AudioPlan,
	type AudioPreference,
	type Opened,
	openPlan,
	stereoFolder,
	type TransmuxReason,
} from "#lib/player/transmux-plan.js";

// Both decoders run their WASM in a worker of their own.
registerAc3Decoder();
registerDtsDecoder();

export type {
	AudioPreference,
	TransmuxReason,
} from "#lib/player/transmux-plan.js";

/** How far past the playhead the pipeline runs before it waits. */
const AHEAD_SECONDS = 30;
/**
 * How long a seek settles before the pipeline restarts for it: tapping skip
 * five times used to start (and drop) five downloads, each from the keyframe
 * before its target, up to 10 MB apiece on a 2160p release.
 */
const SEEK_SETTLE_MS = 300;
/** Media kept this far behind the playhead when the buffer fills up. */
const KEEP_BEHIND_SECONDS = 10;
/**
 * A host that never answers must not hold the banner or the error back
 * forever. Finding where to read the file (a resolver link minting a CDN
 * link, then a probe of it) and opening it are timed apart: a debrid CDN can
 * take 10 s to send a cold file's first bytes, and opening a Matroska file
 * reads its start and its end, so one 15 s budget for both gave up on a
 * two-language film and left it on its first audio track. The file plays as
 * is meanwhile, so the longer wait holds nothing back.
 */
const SOURCE_TIMEOUT_MS = 20_000;
const OPEN_TIMEOUT_MS = 45_000;

/**
 * How much of the file's bytes stay in memory (mediabunny's default is
 * 64 MiB, about two minutes of a 2160p release): a seek back past what the
 * media buffer kept reads them from here, not from the network again. Sized to
 * the device's memory where the browser says (Chromium's `deviceMemory`).
 */
function fileCacheBytes(): number {
	const memory = (globalThis.navigator as { deviceMemory?: number } | undefined)
		?.deviceMemory;
	const mib =
		memory === undefined ? 128 : memory >= 4 ? 192 : memory >= 2 ? 96 : 64;
	return mib * 1024 * 1024;
}
interface Attachment {
	el: HTMLVideoElement;
	mediaSource: MediaSource;
	buffer: SourceBuffer;
	mime: string;
	onFatal: (message: string) => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function ahead(el: HTMLVideoElement) {
	return bufferedAhead(timeRanges(el.buffered), el.currentTime);
}

function idle(buffer: SourceBuffer) {
	return buffer.updating
		? new Promise((resolve) =>
				buffer.addEventListener("updateend", resolve, { once: true }),
			)
		: Promise.resolve();
}

/**
 * Opens `src` in the browser and checks the fix can work : the host allows
 * CORS range reads, the video codec plays through MSE, and there is an audio
 * track to copy or one the WASM decoders handle. Touches no element; `null`
 * means leave playback as it is.
 */
export async function prepareTransmux(
	src: string,
	reason: TransmuxReason,
	preference: AudioPreference,
): Promise<TransmuxSession | null> {
	const kind = mse.mediaSourceKind();
	if (!kind) {
		return null;
	}
	const began = performance.now();
	// A `<video>` plays a file from another host whatever its CORS headers, but
	// reading the bytes needs them: see `directSource` for where they come from.
	const readable = await Promise.race([
		directSource.source(src, location.href),
		sleep(SOURCE_TIMEOUT_MS).then(() => null),
	]);
	if (!readable) {
		playerLog("fix: no readable source", {
			ms: performance.now() - began,
			reason,
		});
		return null;
	}
	const found = performance.now();
	// A dead link fails at once while probing; a blip mid-film keeps retrying.
	const retry: { live: boolean } = { live: false };
	const subtitles = new MkvTextTracks();
	const input = new Input({
		source: new UrlSource(readable.url, {
			requestInit: { credentials: "omit" },
			maxCacheSize: fileCacheBytes(),
			fetchFn: sourceFetch({
				src,
				first: readable,
				fetchFn: subtitles.fetch,
				retry,
			}),
			getRetryDelay: (attempts) =>
				retry.live ? Math.min(0.5 * 2 ** attempts, 8) : null,
		}),
		formats: [MATROSKA, MP4],
	});
	const opened = await Promise.race([
		openPlan(input, reason, preference, kind).catch(() => null),
		sleep(OPEN_TIMEOUT_MS).then(() => null),
	]);
	playerLog(opened ? "fix: opened" : "fix: not used", {
		sourceMs: found - began,
		openMs: performance.now() - found,
		tracks: opened?.audio.length ?? 0,
		reason,
	});
	if (!opened) {
		input.dispose();
		return null;
	}
	retry.live = true;
	return new TransmuxSession(input, opened, subtitles);
}

/**
 * One file re-muxed into a `<video>` through MSE : video packets untouched,
 * each audio track copied when the browser decodes it, else decoded (in WASM
 * when the browser can't) and re-encoded to stereo; so is surround on a device
 * that plays out stereo, and every track on a phone. Runs `AHEAD_SECONDS` past
 * the playhead and restarts from the keyframe before any seek that leaves the
 * buffer, once the seeks settle (`SEEK_SETTLE_MS`). What it buffered before
 * stays (see `seekRestart`): a seek back into it plays at once, and the
 * pipeline carries on from its end.
 */
export class TransmuxSession {
	readonly audioTracks: AudioTrackOption[];
	readonly #input: Input;
	readonly #opened: Opened;
	readonly #keyPackets: EncodedPacketSink;
	readonly #subtitles: MkvTextTracks;
	#active: number;
	#disposed = false;
	#generation = 0;
	#conversion: Conversion | null = null;
	/** The time the running pipeline was started for, until its data lands. */
	#pendingTarget: number | null = null;
	#attached: Attachment | null = null;
	/**
	 * Where the running pipeline writes next: the end of its range as of the
	 * last append. Followed append by append, never found again from where it
	 * started, since the browser drops media behind the playhead (its start
	 * included) as the film plays. `null` before the first pipeline.
	 */
	#writeHead: number | null = null;
	/** Where the media kept ahead of it begins: it stops rewriting there. */
	#keptFrom = Number.POSITIVE_INFINITY;
	/** Set while a seek settles: the running pipeline holds its downloads. */
	#seekTimer: ReturnType<typeof setTimeout> | undefined;
	#restartedAt = 0;

	constructor(input: Input, opened: Opened, subtitles: MkvTextTracks) {
		this.#input = input;
		this.#subtitles = subtitles;
		this.#opened = opened;
		this.#active = opened.active;
		this.#keyPackets = new EncodedPacketSink(opened.video);
		this.audioTracks = opened.audio.map((plan, index) => ({
			id: index,
			label: audioTrackLabel(
				plan.track,
				m.player_audio_track_fallback({ number: index + 1 }),
			),
			language: plan.track.languageCode,
			original: plan.track.disposition.original,
		}));
	}

	get activeAudioTrack() {
		return this.#active;
	}

	/** The active audio track is decoded and re-encoded, not copied. */
	get converting() {
		return !this.#opened.audio[this.#active].copy;
	}

	get disposed() {
		return this.#disposed;
	}

	/** Takes over the element at `startAt`. Returns the teardown, which disposes. */
	attach(
		el: HTMLVideoElement,
		startAt: number,
		onFatal: (message: string) => void,
	): () => void {
		const mediaSource = new this.#opened.kind.ctor();
		const objectUrl = URL.createObjectURL(mediaSource);
		const onSeeking = () => {
			if (el.currentTime === this.#pendingTarget) {
				return;
			}
			clearTimeout(this.#seekTimer);
			this.#seekTimer = setTimeout(() => {
				this.#seekTimer = undefined;
				this.#seekTo(el);
			}, SEEK_SETTLE_MS);
		};
		// Playback ran to the end of media kept from before, past which the
		// pipeline isn't writing: carry on from there. A playhead in no range
		// is the pipeline just behind (a slow network): it is coming, and
		// restarting it would only throw its download away.
		const onWaiting = () => {
			if (
				!el.seeking &&
				this.#pendingTarget === null &&
				rangeAt(timeRanges(el.buffered), el.currentTime)
			) {
				this.#seekTo(el);
			}
		};
		const managed = mse.watchManaged(el, this.#opened.kind, () => {
			if (this.#pendingTarget === null) {
				void this.#restart(el.currentTime);
			}
		});
		mediaSource.addEventListener(
			"sourceopen",
			() => {
				// biome-ignore lint/suspicious/noUnnecessaryConditions: dispose() sets it (Biome 2.5.14 infers the field as its initial `false`)
				if (this.#disposed) {
					return;
				}
				const mime = this.#opened.audio[this.#active].mime;
				const buffer = mediaSource.addSourceBuffer(mime);
				mediaSource.duration = this.#opened.duration;
				this.#attached = { el, mediaSource, buffer, mime, onFatal };
				el.currentTime = startAt;
				el.addEventListener("seeking", onSeeking);
				el.addEventListener("waiting", onWaiting);
				managed.watch(buffer);
				void this.#restart(startAt);
			},
			{ once: true },
		);
		el.src = objectUrl;
		this.#subtitles.attach(el);
		return () => {
			this.#subtitles.detach();
			this.dispose();
			el.removeEventListener("seeking", onSeeking);
			el.removeEventListener("waiting", onWaiting);
			URL.revokeObjectURL(objectUrl);
			el.removeAttribute("src");
			el.load();
			managed.release();
		};
	}

	selectAudioTrack(id: number) {
		if (!this.#attached || id === this.#active || !this.#opened.audio[id]) {
			return;
		}
		this.#active = id;
		// What's buffered speaks the other language: none of it stays.
		void this.#restart(this.#attached.el.currentTime, true);
	}

	dispose() {
		// biome-ignore lint/suspicious/noUnnecessaryConditions: dispose() sets it (Biome 2.5.14 infers the field as its initial `false`)
		if (this.#disposed) {
			return;
		}
		this.#disposed = true;
		this.#generation += 1;
		clearTimeout(this.#seekTimer);
		void this.#conversion?.cancel().catch(() => undefined);
		this.#conversion = null;
		this.#attached = null;
		this.#input.dispose();
	}

	/**
	 * Full : drop what's well behind the playhead and media kept past the
	 * pipeline's range, then wait for the playhead to advance.
	 */
	async #evict({ el, buffer }: Attachment) {
		const spans = evictable(
			timeRanges(buffer.buffered),
			el.currentTime,
			this.#writeHead ?? Number.POSITIVE_INFINITY,
			KEEP_BEHIND_SECONDS,
		);
		for (const span of spans) {
			buffer.remove(span.start, span.end);
			// biome-ignore lint/performance/noAwaitInLoops: one removal at a time on one buffer
			await idle(buffer);
		}
		await sleep(500);
	}

	/** Where a seek (or a stall) leaves the playhead, restart if it needs it. */
	#seekTo(el: HTMLVideoElement) {
		if (!this.#attached || this.#disposed) {
			return;
		}
		const at = seekRestart(
			timeRanges(el.buffered),
			el.currentTime,
			this.#writeHead,
			this.#opened.duration,
		);
		if (at !== null) {
			playerLog("seek: restart", { to: el.currentTime, from: at });
			void this.#restart(at);
		}
	}

	/** After an append: follow the pipeline's range, and skip kept media. */
	#track(buffer: SourceBuffer, mine: number) {
		if (this.#writeHead === null) {
			return;
		}
		const range = rangeAt(timeRanges(buffer.buffered), this.#writeHead);
		if (range) {
			this.#writeHead = range.end;
		}
		const merged = mergedInto(range, this.#keptFrom);
		if (merged !== null && mine === this.#generation) {
			playerLog("seek: reached kept media", { skipTo: merged });
			void this.#restart(merged);
		}
	}

	/** False when the buffer was full : room was made, try again. */
	async #tryAppend(
		attached: Attachment,
		data: Uint8Array<ArrayBuffer>,
		mine: number,
	) {
		await idle(attached.buffer);
		if (mine !== this.#generation) {
			return true;
		}
		try {
			attached.buffer.appendBuffer(data);
		} catch (error) {
			if ((error as DOMException).name !== "QuotaExceededError") {
				throw error;
			}
			await this.#evict(attached);
			return false;
		}
		await idle(attached.buffer);
		if (mine !== this.#generation) {
			return true;
		}
		if (this.#pendingTarget !== null && ahead(attached.el) > 0) {
			playerLog("seek: playing", {
				at: attached.el.currentTime,
				ms: performance.now() - this.#restartedAt,
			});
			this.#pendingTarget = null;
		}
		this.#track(attached.buffer, mine);
		return true;
	}

	async #append(data: Uint8Array<ArrayBuffer>, mine: number) {
		while (this.#attached && mine === this.#generation) {
			// biome-ignore lint/performance/noAwaitInLoops: one buffer, one append at a time, retried until it fits
			if (await this.#tryAppend(this.#attached, data, mine)) {
				return;
			}
		}
	}

	/**
	 * Stops the running pipeline, and empties the buffer when `clear` (a new
	 * audio track). False when superseded.
	 */
	async #reset(
		{ mediaSource, buffer }: Attachment,
		mine: number,
		clear: boolean,
	) {
		const previous = this.#conversion;
		this.#conversion = null;
		await previous?.cancel().catch(() => undefined);
		await idle(buffer);
		if (mine !== this.#generation) {
			return false;
		}
		if (mediaSource.readyState === "open") {
			buffer.abort();
		}
		if (clear && buffer.buffered.length > 0) {
			buffer.remove(0, Number.POSITIVE_INFINITY);
			await idle(buffer);
		}
		return mine === this.#generation;
	}

	#output(el: HTMLVideoElement, mine: number) {
		return new SteadyAudioOutput({
			format: new Mp4OutputFormat({
				fastStart: "fragmented",
				minimumFragmentDuration: 1,
			}),
			target: new StreamTarget(
				new WritableStream({
					write: async (chunk) => {
						await this.#append(chunk.data, mine);
						// Enough is buffered, a seek is settling (its target may
						// need none of this), or a managed source asked to pause.
						while (
							mine === this.#generation &&
							(this.#seekTimer !== undefined ||
								ahead(el) > AHEAD_SECONDS ||
								mse.streamingPaused(this.#attached?.mediaSource, ahead(el)))
						) {
							// biome-ignore lint/performance/noAwaitInLoops: backpressure, polled until the playhead catches up
							await sleep(250);
						}
					},
				}),
			),
		});
	}

	async #restart(time: number, clear = false) {
		const attached = this.#attached;
		if (!attached) {
			return;
		}
		clearTimeout(this.#seekTimer);
		this.#seekTimer = undefined;
		const mine = ++this.#generation;
		this.#pendingTarget = time;
		this.#restartedAt = performance.now();
		if (!(await this.#reset(attached, mine, clear))) {
			return;
		}
		const key =
			time > 0
				? await this.#keyPackets.getKeyPacket(time, { metadataOnly: true })
				: null;
		const start = key?.timestamp ?? (await this.#input.getFirstTimestamp());
		if (mine !== this.#generation) {
			return;
		}
		const plan = this.#opened.audio[this.#active];
		if (plan.mime !== attached.mime) {
			attached.buffer.changeType(plan.mime);
			attached.mime = plan.mime;
		}
		// Fragments are written from 0; this puts them back on the file's clock.
		attached.buffer.timestampOffset = start;
		// Its output lands in (or after) whatever is buffered at `start`, and
		// stops rewriting where the next media kept from before begins.
		const ranges = timeRanges(attached.buffer.buffered);
		this.#writeHead = rangeAt(ranges, start)?.end ?? start;
		this.#keptFrom = nextRangeStart(ranges, this.#writeHead);
		playerLog("seek: keyframe", { target: time, keyframe: start });
		const conversion = await this.#convert(attached.el, plan, start, mine);
		if (mine !== this.#generation) {
			return;
		}
		this.#conversion = conversion;
		this.#run(conversion, attached, mine);
	}

	#convert(el: HTMLVideoElement, plan: AudioPlan, start: number, mine: number) {
		const { video, encoded } = this.#opened;
		return Conversion.init({
			input: this.#input,
			output: this.#output(el, mine),
			tracks: "all",
			trim: { start },
			video: (track) => (track.id === video.id ? {} : { discard: true }),
			audio: (track) => {
				if (track.id !== plan.track.id) {
					return { discard: true };
				}
				return plan.copy || !encoded
					? {}
					: {
							codec: encoded,
							forceTranscode: true,
							process: stereoFolder(),
							processedNumberOfChannels: 2,
						};
			},
			tags: {},
			showWarnings: false,
		});
	}

	#run(conversion: Conversion, attached: Attachment, mine: number) {
		const { mediaSource, buffer, onFatal } = attached;
		conversion
			.execute()
			.then(async () => {
				await idle(buffer);
				if (mine === this.#generation && mediaSource.readyState === "open") {
					mediaSource.endOfStream();
				}
			})
			.catch(() => {
				if (mine === this.#generation) {
					onFatal(m.player_error_stream());
				}
			});
	}
}
