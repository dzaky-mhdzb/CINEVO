import { registerAc3Decoder } from "@mediabunny/ac3";
import { registerDtsDecoder } from "@mediabunny/dts";
import {
	AudioSample,
	Conversion,
	EncodedPacketSink,
	getFirstEncodableAudioCodec,
	Input,
	type InputAudioTrack,
	type InputVideoTrack,
	MATROSKA,
	type MediaCodec,
	MP4,
	Mp4OutputFormat,
	Output,
	StreamTarget,
	UrlSource,
} from "mediabunny";
import { proxiedUrl } from "#lib/downloads/files.js";
import { m } from "#lib/i18n/index.js";
import { preferredTrackIndex } from "#lib/player/audio-language.js";
import { downmixToStereo, StereoLimiter } from "#lib/player/downmix.js";
import type { AudioTrackOption } from "#lib/player/media.js";
import { MkvTextTracks } from "#lib/player/mkv-text-tracks.js";
import * as mse from "#lib/player/mse.js";
import { readableHere } from "#lib/player/read-probe.js";
import {
	aacChannelConfiguration,
	audioTrackLabel,
	bufferedAhead,
	foldsDown,
	timeRanges,
	transmuxMime,
} from "#lib/player/transmux.js";

// Both decoders run their WASM in a worker of their own.
registerAc3Decoder();
registerDtsDecoder();

/** How far past the playhead the pipeline runs before it waits. */
const AHEAD_SECONDS = 30;
/** A host that never answers must not hold the banner or the error back forever. */
const PREPARE_TIMEOUT_MS = 15_000;
const ENCODED_CODEC_STRING = { aac: "mp4a.40.2", opus: "opus" } as const;
type EncodedCodec = keyof typeof ENCODED_CODEC_STRING;

/**
 * Why the player asks : `probe` (every direct file, as playback starts : fix
 * when the browser can't decode its audio or switch its tracks), `silent` (it plays without
 * sound), `container` (`<video>` refused the file outright), or `subtitles`
 * (the viewer picked one of the file's own subtitles, which `<video>` can't
 * show from a Matroska file).
 */
export type TransmuxReason = "probe" | "silent" | "container" | "subtitles";

/** The audio track to start on : an explicit index, else the first in a wanted language. */
export interface AudioPreference {
	languages: string[];
	track: number | null;
}

interface AudioPlan {
	track: InputAudioTrack;
	mime: string;
	/** MSE takes it as is : packets go through untouched. */
	copy: boolean;
	/**
	 * `<video>` would play this track as well on its own, in whatever
	 * container: it decodes the codec, and the track needs no fold to stereo.
	 */
	native: boolean;
}

interface Opened {
	video: InputVideoTrack;
	audio: AudioPlan[];
	encoded: EncodedCodec | null;
	active: number;
	duration: number;
	/** The MSE to play it through (see `mse.ts`). */
	kind: mse.MseKind;
}

interface Attachment {
	el: HTMLVideoElement;
	mediaSource: MediaSource;
	buffer: SourceBuffer;
	mime: string;
	onFatal: (message: string) => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Where the re-encoded audio's peaks are held, about -2 dBFS. A lossy encoder
 * overshoots its input's peaks, so a signal limited right at full scale (or at
 * -0.9 dB, as before) still decodes past it and clips in the phone's decoder.
 */
const ENCODE_CEILING = 0.8;

/**
 * The audio `process` step for one conversion : any channel count to stereo,
 * limited so a loud scene reaches the encoder without clipping. Stereo tracks
 * go through the limiter too: a decoded AC-3 / E-AC-3 track can sit past full
 * scale on its own, no fold-down needed, and only the fold used to be limited,
 * so a 2.0 track (the usual dub on a multi-language release) still crackled.
 */
function stereoFolder(): (sample: AudioSample) => AudioSample {
	const limiter = new StereoLimiter(ENCODE_CEILING);
	return (sample) => {
		const frames = sample.numberOfFrames;
		const planes = Array.from(
			{ length: sample.numberOfChannels },
			(_, planeIndex) => {
				const plane = new Float32Array(frames);
				sample.copyTo(plane, { planeIndex, format: "f32-planar" });
				return plane;
			},
		);
		const stereo = downmixToStereo(planes);
		limiter.process(
			stereo.subarray(0, frames),
			stereo.subarray(frames),
			sample.sampleRate,
		);
		return new AudioSample({
			data: stereo,
			format: "f32-planar",
			numberOfChannels: 2,
			sampleRate: sample.sampleRate,
			timestamp: sample.timestamp,
		});
	};
}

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
	const readable = await Promise.race([
		readableSource(src),
		sleep(PREPARE_TIMEOUT_MS).then(() => null),
	]);
	if (!readable) {
		return null;
	}
	// A dead link fails at once while probing; a blip mid-film keeps retrying.
	const retry: { live: boolean } = { live: false };
	const subtitles = new MkvTextTracks();
	const input = new Input({
		source: new UrlSource(readable.url, {
			// The pass-through is signed-in only; the stream host gets no cookies.
			requestInit: { credentials: readable.proxied ? "same-origin" : "omit" },
			fetchFn: subtitles.fetch as typeof fetch,
			getRetryDelay: (attempts) =>
				retry.live ? Math.min(0.5 * 2 ** attempts, 8) : null,
		}),
		formats: [MATROSKA, MP4],
	});
	const opened = await Promise.race([
		open(input, reason, preference, kind).catch(() => null),
		sleep(PREPARE_TIMEOUT_MS).then(() => null),
	]);
	if (!opened) {
		input.dispose();
		return null;
	}
	retry.live = true;
	return new TransmuxSession(input, opened, subtitles);
}

/**
 * Where to read the file's bytes from. A `<video>` plays a file from another
 * host whether or not that host allows this page in (CORS), but reading the
 * bytes does need it, and most debrid hosts send no CORS headers. Those go
 * through the server's same-origin pass-through, which then carries the film:
 * only for a file this pipeline must take over (several audio tracks the
 * browser can't switch, or audio it can't decode), since `open` gives up on
 * any other before playback starts.
 */
async function readableSource(
	src: string,
): Promise<{ url: string; proxied: boolean }> {
	// Not readable here (CORS, or unreachable, which the pass-through reports
	// too): through the pass-through.
	return (await readableHere(src, location.href))
		? { url: src, proxied: false }
		: { url: proxiedUrl(src), proxied: true };
}

async function opensNatively(input: Input): Promise<boolean> {
	return (
		(await input.getFormat()) !== MATROSKA ||
		document.createElement("video").canPlayType("video/x-matroska") !== ""
	);
}

async function encodableCodec(): Promise<EncodedCodec | null> {
	const first = await getFirstEncodableAudioCodec(["aac", "opus"], {
		numberOfChannels: 2,
	});
	return first === "aac" || first === "opus" ? first : null;
}

const AUDIO_CONTAINERS = ["audio/mp4", "audio/webm", "audio/ogg"];

/** Whether `<video>` plays this audio codec by itself, whatever MSE accepts. */
function decodesNatively(codecString: string | null): boolean {
	if (!codecString) {
		return false;
	}
	const probe = document.createElement("video");
	return AUDIO_CONTAINERS.some(
		(container) =>
			probe.canPlayType(`${container}; codecs="${codecString}"`) !== "",
	);
}

function bytesOf(source: AllowSharedBufferSource): Uint8Array {
	return ArrayBuffer.isView(source)
		? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
		: new Uint8Array(source);
}

/**
 * AAC whose speaker layout sits in a program_config_element (channel
 * configuration 0, as in many 7.1 encodes): `isTypeSupported` says yes, but
 * Chrome's MSE fails the first append and the film never starts. Its decoder
 * plays it, so such a track is re-encoded whenever it can be; copied only
 * where nothing else could play it, as other browsers may take it.
 */
async function copyRefused(
	track: InputAudioTrack,
	encoded: EncodedCodec | null,
): Promise<boolean> {
	if (track.codec !== "aac" || encoded === null) {
		return false;
	}
	const description = (await track.getDecoderConfig())?.description;
	return (
		description !== undefined &&
		aacChannelConfiguration(bytesOf(description)) === 0 &&
		(await track.canDecode())
	);
}

/**
 * How many channels this device plays out, as Web Audio reports it: 2 on a
 * phone, more on a computer wired to surround speakers. 2 when it can't tell.
 */
function outputChannelCount(): number {
	if (typeof AudioContext === "undefined") {
		return 2;
	}
	try {
		const context = new AudioContext();
		const channels = context.destination.maxChannelCount;
		void context.close().catch(() => undefined);
		return channels;
	} catch {
		return 2;
	}
}

/**
 * A phone or a tablet: a touch screen first, as the player's other touch
 * rules tell one (see `mobile.svelte.ts`). A lossy track decodes past full
 * scale wherever it was mastered hot, and a phone clips that where a computer's
 * mixer has the headroom, so a copied stereo dub crackled there although
 * nothing folds it.
 */
function onPhone(): boolean {
	return (
		typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
	);
}

interface PlanContext {
	videoCodec: string;
	reason: TransmuxReason;
	copyable: MediaCodec[];
	encoded: EncodedCodec | null;
	/** What the device plays out, from `outputChannelCount`. */
	outputChannels: number;
	/** Every track goes through the limiter, from `onPhone`. */
	phone: boolean;
	/** Whether this browser's MSE takes the MIME type. */
	supports: (mime: string) => boolean;
}

/** The track decoded and re-encoded to stereo, when this browser can. */
async function convertedPlan(
	track: InputAudioTrack,
	context: PlanContext,
	fold: boolean,
): Promise<AudioPlan | null> {
	if (!(context.encoded && (await track.canDecode()))) {
		return null;
	}
	const mime = transmuxMime(
		context.videoCodec,
		ENCODED_CODEC_STRING[context.encoded],
	);
	if (!context.supports(mime)) {
		return null;
	}
	const native =
		!fold && decodesNatively(await track.getCodecParameterString());
	return { track, mime, copy: false, native };
}

async function planAudio(
	track: InputAudioTrack,
	context: PlanContext,
): Promise<AudioPlan | null> {
	const codecString = await track.getCodecParameterString();
	const copyMime = codecString
		? transmuxMime(context.videoCodec, codecString)
		: null;
	// A track that played silent is never trusted to play as is.
	const copy: AudioPlan | null =
		context.reason !== "silent" &&
		track.codec &&
		context.copyable.includes(track.codec) &&
		copyMime &&
		context.supports(copyMime)
			? { track, mime: copyMime, copy: true, native: true }
			: null;
	const refused = copy !== null && (await copyRefused(track, context.encoded));
	// Surround the browser would fold itself (see `foldsDown`) is folded here,
	// and on a phone every track is limited (see `onPhone`).
	const fold = foldsDown(
		await track.getNumberOfChannels(),
		context.outputChannels,
	);
	if (copy && !(fold || refused || context.phone)) {
		return copy;
	}
	// A track that can't be re-encoded is still copied, as the browser's own
	// fold (or a clipped peak) beats silence; a copy MSE refuses would only fail
	// the append.
	return (await convertedPlan(track, context, fold)) ?? (refused ? null : copy);
}

/** The plan to start on, and whether `<video>` alone would have played it. */
function startingTrack(
	audio: AudioPlan[],
	primaryId: number | undefined,
	preference: AudioPreference,
) {
	const primary = Math.max(
		0,
		audio.findIndex((plan) => plan.track.id === primaryId),
	);
	const wanted =
		preference.track !== null && audio[preference.track]
			? preference.track
			: preferredTrackIndex(
					audio.map((plan) => ({
						language: plan.track.languageCode,
						original: plan.track.disposition.original,
					})),
					preference.languages,
				);
	const active = wanted === -1 ? primary : wanted;
	// Browsers without a track switcher play the file's first or default track.
	const theirs = wanted === -1 || (active === primary && active === 0);
	return { active, native: audio[active].native && theirs };
}

async function open(
	input: Input,
	reason: TransmuxReason,
	preference: AudioPreference,
	kind: mse.MseKind,
): Promise<Opened | null> {
	const video = await input.getPrimaryVideoTrack();
	const videoCodec = await video?.getCodecParameterString();
	if (!(video && videoCodec)) {
		return null;
	}
	const context: PlanContext = {
		videoCodec,
		reason,
		copyable: new Mp4OutputFormat().getSupportedCodecs(),
		encoded: await encodableCodec(),
		outputChannels: outputChannelCount(),
		phone: onPhone(),
		supports: (mime) => kind.ctor.isTypeSupported(mime),
	};
	const plans = await Promise.all(
		(await input.getAudioTracks()).map((track) => planAudio(track, context)),
	);
	const audio = plans.filter((plan) => plan !== null);
	if (audio.length === 0) {
		return null;
	}
	const primary = await input.getPrimaryAudioTrack();
	const { active, native } = startingTrack(audio, primary?.id, preference);
	// Direct files need MSE for track selection when the native API is absent,
	// and always when the element can't open the container (Matroska in WebKit,
	// which stalls on it rather than failing).
	if (reason === "probe" && native && (await opensNatively(input))) {
		if (audio.length < 2) {
			return null;
		}
		if ("audioTracks" in document.createElement("video")) {
			return null;
		}
	}
	const duration = await input.computeDuration();
	return { video, audio, encoded: context.encoded, active, duration, kind };
}

/**
 * One file re-muxed into a `<video>` through MSE : video packets untouched,
 * each audio track copied when the browser decodes it, else decoded (in WASM
 * when the browser can't) and re-encoded to stereo; so is surround on a device
 * that plays out stereo, and every track on a phone. Runs `AHEAD_SECONDS` past
 * the playhead and restarts from the keyframe before any seek that leaves the
 * buffer.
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
			if (el.currentTime !== this.#pendingTarget && ahead(el) === 0) {
				void this.#restart(el.currentTime);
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
		void this.#restart(this.#attached.el.currentTime);
	}

	dispose() {
		// biome-ignore lint/suspicious/noUnnecessaryConditions: dispose() sets it (Biome 2.5.14 infers the field as its initial `false`)
		if (this.#disposed) {
			return;
		}
		this.#disposed = true;
		this.#generation += 1;
		void this.#conversion?.cancel().catch(() => undefined);
		this.#conversion = null;
		this.#attached = null;
		this.#input.dispose();
	}

	/** Full : drop what's behind the playhead, then wait for it to advance. */
	async #evict({ el, buffer }: Attachment) {
		const behind = el.currentTime - 10;
		if (behind > 0) {
			buffer.remove(0, behind);
			await idle(buffer);
		}
		await sleep(500);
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
		if (ahead(attached.el) > 0) {
			this.#pendingTarget = null;
		}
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

	/** Stops the running pipeline and empties the buffer. False when superseded. */
	async #reset({ mediaSource, buffer }: Attachment, mine: number) {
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
		if (buffer.buffered.length > 0) {
			buffer.remove(0, Number.POSITIVE_INFINITY);
			await idle(buffer);
		}
		return mine === this.#generation;
	}

	#output(el: HTMLVideoElement, mine: number) {
		return new Output({
			format: new Mp4OutputFormat({
				fastStart: "fragmented",
				minimumFragmentDuration: 1,
			}),
			target: new StreamTarget(
				new WritableStream({
					write: async (chunk) => {
						await this.#append(chunk.data, mine);
						// Enough is buffered, or a managed source asked to pause.
						while (
							mine === this.#generation &&
							(ahead(el) > AHEAD_SECONDS ||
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

	async #restart(time: number) {
		const attached = this.#attached;
		if (!attached) {
			return;
		}
		const mine = ++this.#generation;
		this.#pendingTarget = time;
		if (!(await this.#reset(attached, mine))) {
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
