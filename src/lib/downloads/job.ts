import { eachUntilFailure } from "./fan-out.ts";
import { PLAN_FILE } from "./files.ts";
import {
	chooseAudio,
	chooseVariant,
	DownloadError,
	isHlsPlaylist,
	isMasterPlaylist,
	localMasterPlaylist,
	type PlannedFile,
	parseMasterPlaylist,
	planMediaPlaylist,
} from "./hls.ts";
import { isStandInClip } from "./stand-in.ts";
import type {
	DownloadedSubtitle,
	DownloadFailure,
	DownloadRecord,
	NewDownload,
	WorkerEvent,
} from "./types.ts";

/**
 * One download, start to finish, against whatever holds the bytes: the
 * browser's private file system (the download worker) or a folder on disk
 * (the desktop app's server, see `local-downloads.ts`).
 *
 * Resumable either way: a direct file continues with a `Range` request from
 * the bytes already on disk, and an HLS copy records each finished file in
 * `plan.json` and skips it next time.
 */

/** Paths are relative to the download's own directory: `media`, `subs/1.srt`. */
export interface Disk {
	readText: (path: string) => Promise<string | null>;
	/** 0 when the file isn't there. */
	size: (path: string) => Promise<number>;
	/** Replaces the file; returns the bytes written. */
	writeWhole: (path: string, data: Uint8Array | string) => Promise<number>;
	open: (path: string) => Promise<Writer>;
	/** Throws a `storage:` `DownloadError` when `bytes` won't fit. */
	ensureRoom: (bytes: number) => Promise<void>;
}

export interface Writer {
	write: (data: Uint8Array, at: number) => void | Promise<void>;
	truncate: (size: number) => void | Promise<void>;
	close: () => void | Promise<void>;
}

/**
 * Fetches `url`, rejecting with `Aborted` once `signal` is. `plan` says how:
 * through the browser's same-origin pass-through, with the addon's headers.
 */
export type SourceFetch = (
	url: string,
	plan: Pick<Plan, "viaProxy" | "requestHeaders">,
	signal: AbortSignal,
	range?: { start: number; end: number | null } | null,
) => Promise<Response>;

/** Segments are small and many; a few at a time keeps a CDN happy. */
const SEGMENT_CONCURRENCY = 3;
const PROGRESS_INTERVAL_MS = 250;
/** Tries in a row that bring nothing new before a download gives up. */
const MAX_TRIES = 6;
const MAX_WAIT_MS = 30_000;
/** A host that is busy or restarting, not one that says no. */
const PASSING_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export interface Plan {
	kind: "file" | "hls";
	entry: string;
	mimeType: string | null;
	/** HLS only : every file to fetch, playlists excluded (written up front). */
	files: PlannedFile[];
	done: string[];
	/** The source needed the same-origin pass-through; keep using it. */
	viaProxy: boolean;
	/** The addon's headers for the stream's own requests, never a subtitle's. */
	requestHeaders?: Record<string, string>;
	subtitles: DownloadedSubtitle[];
	totalBytes: number | null;
}

export class Aborted extends Error {}

/** The connection dropped, or the host is having a moment: worth asking again. */
class Interrupted extends Error {}

function isPassing(error: unknown): boolean {
	if (error instanceof DownloadError) {
		const status = /^http:(\d+)$/.exec(error.code)?.[1];
		return status !== undefined && PASSING_STATUS.has(Number(status));
	}
	// `fetch` reports a lost connection as a TypeError.
	return error instanceof Interrupted || error instanceof TypeError;
}

/** 1 s, 2 s, 4 s … before the next try, cut short by an abort. */
function pause(tries: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const stop = () => {
			clearTimeout(timer);
			reject(new Aborted());
		};
		const timer = setTimeout(
			() => {
				signal.removeEventListener("abort", stop);
				resolve();
			},
			Math.min(1000 * 2 ** (tries - 1), MAX_WAIT_MS),
		);
		if (signal.aborted) {
			stop();
			return;
		}
		signal.addEventListener("abort", stop, { once: true });
	});
}

/** `work`, again after each passing failure; `moved` says the last try got somewhere. */
async function persist<T>(
	signal: AbortSignal,
	work: () => Promise<T>,
	moved: () => boolean = () => false,
): Promise<T> {
	let tries = 0;
	for (;;) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one try after another is the point
			return await work();
		} catch (error) {
			if (signal.aborted || !isPassing(error)) {
				throw error;
			}
			tries = moved() ? 1 : tries + 1;
			if (tries >= MAX_TRIES) {
				throw error;
			}
			await pause(tries, signal);
		}
	}
}

function refuseStandIn(
	job: Job,
	response: Response,
	totalBytes: number | null,
): void {
	if (
		isStandInClip({
			url: response.url,
			contentType: response.headers.get("content-type"),
			totalBytes,
			expectedBytes: job.record.expectedBytes,
		})
	) {
		throw new DownloadError("The addon sent a notice, not it.", "not-ready");
	}
}

/** The whole file's size from a range answer, when the host lets it be read. */
function rangeTotal(response: Response): number | null {
	const total = /\/(\d+)$/.exec(
		response.headers.get("content-range") ?? "",
	)?.[1];
	return total ? Number(total) : null;
}

/** What a download that threw failed with: a code the page words. */
export function failureOf(error: unknown): DownloadFailure {
	return error instanceof DownloadError ? error.code : "failed";
}

/** A free-space check against `free` bytes, for a `Disk`. */
export function checkRoom(bytesNeeded: number, free: number): void {
	if (bytesNeeded > free) {
		const gb = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
		throw new DownloadError(
			`Not enough storage: this needs ${gb(bytesNeeded)}, ${gb(free)} is free.`,
			`storage:${bytesNeeded}:${free}`,
		);
	}
}

function checkedResponse(response: Response, what: string): Response {
	if (response.ok || response.status === 416) {
		return response;
	}
	throw new DownloadError(
		`${what} answered ${response.status}.`,
		`http:${response.status}`,
	);
}

async function loadPlan(disk: Disk): Promise<Plan | null> {
	const text = await disk.readText(PLAN_FILE);
	if (!text) {
		return null;
	}
	try {
		return JSON.parse(text) as Plan;
	} catch {
		return null;
	}
}

/**
 * Writes `plan.json`. Serialised: several segment downloads finish at once and
 * each marks itself done.
 */
function planWriter(disk: Disk, plan: Plan) {
	let chain = Promise.resolve();
	return () => {
		chain = chain.then(async () => {
			await disk.writeWhole(PLAN_FILE, JSON.stringify(plan));
		});
		return chain;
	};
}

function looksLikeHls(url: string, contentType: string | null): boolean {
	return (
		/\.m3u8($|[?#])/i.test(new URL(url).pathname) ||
		/mpegurl/i.test(contentType ?? "")
	);
}

/** One download in progress : what every step below works against. */
interface Job {
	record: DownloadRecord;
	disk: Disk;
	fetchSource: SourceFetch;
	plan: Plan;
	signal: AbortSignal;
	progress: (patch: Partial<DownloadRecord>) => void;
}

async function fetchText(job: Job, url: string, what: string): Promise<string> {
	const response = await job.fetchSource(url, job.plan, job.signal);
	return checkedResponse(response, what).text();
}

/**
 * Probes the source with a one-byte range. A playlist comes back as its text;
 * anything else is a direct file, and its size and type go on the plan.
 */
async function sniffPlaylist(job: Job): Promise<string | null> {
	const { record, plan, signal } = job;
	const probe = checkedResponse(
		await job.fetchSource(record.sourceUrl, plan, signal, {
			start: 0,
			end: 0,
		}),
		"The source",
	);
	const contentType = probe.headers.get("content-type");
	// Only the first chunk is read, then the rest dropped: a server that ignores
	// `Range` would otherwise send a whole film just to be sniffed.
	const reader = probe.body?.getReader();
	const first = reader ? (await reader.read()).value : undefined;
	await reader?.cancel().catch(() => undefined);
	const head = new TextDecoder().decode(
		(first ?? new Uint8Array()).slice(0, 7),
	);
	if (looksLikeHls(record.sourceUrl, contentType) || head === "#EXTM3U") {
		return fetchText(job, record.sourceUrl, "The playlist");
	}
	const whole =
		probe.status === 206 ? null : probe.headers.get("content-length");
	plan.totalBytes = rangeTotal(probe) ?? (whole ? Number(whole) : null);
	refuseStandIn(job, probe, plan.totalBytes);
	plan.mimeType = contentType?.split(";")[0] ?? null;
	return null;
}

/** Plans one media playlist into `<name>` and queues its files. */
async function planPlaylist(
	job: Job,
	source: { url: string; text: string },
	local: { name: string; prefix: string },
): Promise<void> {
	const media = planMediaPlaylist(source.text, source.url, local.prefix);
	await job.disk.writeWhole(local.name, media.playlist);
	job.plan.files.push(...media.files);
}

/** A master playlist: one variant, its separate audio, and a local master. */
async function planMaster(job: Job, playlist: string): Promise<void> {
	const master = parseMasterPlaylist(playlist, job.record.sourceUrl);
	const variant = chooseVariant(master.variants, job.record.quality);
	if (!variant) {
		throw new DownloadError("The playlist lists no video.");
	}
	await planPlaylist(
		job,
		{
			url: variant.url,
			text: await fetchText(job, variant.url, "The video playlist"),
		},
		{ name: "video.m3u8", prefix: "video-" },
	);
	const rendition = chooseAudio(master, variant);
	let audio: Parameters<typeof localMasterPlaylist>[2] = null;
	if (rendition?.url) {
		await planPlaylist(
			job,
			{
				url: rendition.url,
				text: await fetchText(job, rendition.url, "The audio playlist"),
			},
			{ name: "audio.m3u8", prefix: "audio-" },
		);
		audio = { rendition, playlist: "audio.m3u8" };
	}
	await job.disk.writeWhole(
		"index.m3u8",
		localMasterPlaylist(variant, "video.m3u8", audio),
	);
}

/** Decides what the source is and writes the plan (and any playlists) for it. */
async function planDownload(job: Job): Promise<void> {
	const playlist = await sniffPlaylist(job);
	if (playlist === null) {
		return;
	}
	if (!isHlsPlaylist(playlist)) {
		throw new DownloadError("The source is not a playlist.");
	}
	const { plan } = job;
	plan.kind = "hls";
	plan.entry = "index.m3u8";
	plan.mimeType = "application/vnd.apple.mpegurl";
	if (isMasterPlaylist(playlist)) {
		await planMaster(job, playlist);
	} else {
		await planPlaylist(
			job,
			{ url: job.record.sourceUrl, text: playlist },
			{ name: "index.m3u8", prefix: "video-" },
		);
	}
}

async function fetchSubtitles(
	job: Job,
	sources: NewDownload["subtitleSources"],
): Promise<DownloadedSubtitle[]> {
	const kept: DownloadedSubtitle[] = [];
	for (const [index, source] of sources.entries()) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: a handful of small files, one after another, is kinder to a subtitle host than a burst
			const response = await job.fetchSource(
				source.url,
				{ viaProxy: job.plan.viaProxy },
				job.signal,
			);
			if (!response.ok) {
				continue;
			}
			const file = `${index + 1}.srt`;
			await job.disk.writeWhole(`subs/${file}`, await response.text());
			kept.push({ lang: source.lang, sdh: source.sdh, file });
		} catch (error) {
			if (error instanceof Aborted) {
				throw error;
			}
			// A missing subtitle is not worth failing the download for.
		}
	}
	return kept;
}

async function downloadFile(job: Job): Promise<number> {
	const { disk, plan, signal } = job;
	let written = await disk.size("media");
	if (plan.totalBytes !== null && written >= plan.totalBytes) {
		return written;
	}
	if (plan.totalBytes !== null) {
		await disk.ensureRoom(plan.totalBytes - written);
	}
	let before = written;
	await persist(
		signal,
		async () => {
			before = written;
			await fetchRest(job, written, (at) => {
				written = at;
			});
		},
		() => written > before,
	);
	return written;
}

/** The size of the whole file an answer belongs to, as far as it says. */
function fullSize(response: Response, from: number): number | null {
	const length = Number(response.headers.get("content-length"));
	const rest = length > 0 ? length : null;
	if (response.status !== 206) {
		return rest;
	}
	return rangeTotal(response) ?? (rest === null ? null : rest + from);
}

/** Asks for everything from `from` on and writes it; `advance` hears where the file ends now. */
async function fetchRest(
	job: Job,
	from: number,
	advance: (written: number) => void,
): Promise<void> {
	const { record, disk, plan, signal } = job;
	const response = checkedResponse(
		await job.fetchSource(record.sourceUrl, plan, signal, {
			start: from,
			end: null,
		}),
		"The source",
	);
	if (response.status === 416) {
		return;
	}
	const total = fullSize(response, from);
	refuseStandIn(job, response, total);
	const known = plan.totalBytes;
	const changed = total !== null && known !== null && total !== known;
	const partial = response.status === 206;
	if (total !== null && total !== known) {
		// The probe couldn't read `Content-Range` (not CORS-exposed by
		// default), but `Content-Length` always is : it's what's left.
		plan.totalBytes = total;
		await disk.ensureRoom(total - (partial ? from : 0));
	}
	const writer = await disk.open("media");
	let written = from;
	try {
		// The server ignored the range and sent the whole file, or the link now
		// serves another file, whose bytes don't go after ours: start over.
		if (from > 0 && (!partial || changed)) {
			written = 0;
			await writer.truncate(0);
			advance(0);
		}
		if (partial && written !== from) {
			throw new Interrupted("The source changed.");
		}
		written = await writeBody(job, response, written, async (data, at) => {
			await writer.write(data, at);
			advance(at + data.byteLength);
			return at + data.byteLength;
		});
	} finally {
		await writer.close();
	}
	if (plan.totalBytes !== null && written < plan.totalBytes) {
		throw new Interrupted("The source stopped early.");
	}
}

/** Writes an answer's body from `at` on as it arrives; returns where it ends. */
async function writeBody(
	{ plan, signal, progress }: Job,
	response: Response,
	at: number,
	save: (data: Uint8Array<ArrayBuffer>, at: number) => Promise<number>,
): Promise<number> {
	const reader = response.body?.getReader();
	if (!reader) {
		throw new DownloadError("The source sent no data.", "no-data");
	}
	let written = at;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: reading a stream is sequential by nature
		const { done, value } = await reader.read().catch(() => {
			throw signal.aborted
				? new Aborted()
				: new Interrupted("The connection dropped.");
		});
		if (done) {
			return written;
		}
		written = await save(value, written);
		progress({ bytes: written, totalBytes: plan.totalBytes });
	}
}

async function downloadSegments(
	job: Job,
	savePlan: () => Promise<void>,
): Promise<number> {
	const { disk, plan, signal, progress } = job;
	const done = new Set(plan.done);
	let bytes = 0;
	for (const file of plan.files) {
		if (done.has(file.name)) {
			// biome-ignore lint/performance/noAwaitInLoops: summing what is already on disk, before any fetching starts
			bytes += await disk.size(file.name);
		}
	}
	const pending = plan.files.filter((file) => !done.has(file.name));
	await eachUntilFailure(
		pending,
		SEGMENT_CONCURRENCY,
		signal,
		async (file, segmentSignal) => {
			const { response, body } = await persist(segmentSignal, async () => {
				const answer = checkedResponse(
					await job.fetchSource(file.url, plan, segmentSignal, file.range),
					`Segment ${file.name}`,
				);
				return { response: answer, body: await answer.arrayBuffer() };
			});
			let data = new Uint8Array(body);
			if (file.range && response.status !== 206) {
				// The server ignored the range: cut the piece out ourselves.
				data = data.slice(file.range.start, file.range.end + 1);
			}
			bytes += await disk.writeWhole(file.name, data);
			plan.done.push(file.name);
			await savePlan();
			progress({
				bytes,
				filesDone: plan.done.length,
				filesTotal: plan.files.length,
			});
		},
	);
	if (signal.aborted) {
		throw new Aborted();
	}
	return bytes;
}

/**
 * Runs one download and reports it through `emit`: `progress` while it goes,
 * then exactly one of `done`, `failed` or `aborted`. Never rejects.
 */
export async function runDownload(
	command: {
		record: DownloadRecord;
		subtitleSources: NewDownload["subtitleSources"];
	},
	io: { disk: Disk; fetchSource: SourceFetch; signal: AbortSignal },
	emit: (event: WorkerEvent) => void,
): Promise<void> {
	const { record } = command;
	try {
		await run(command.record, command.subtitleSources, io, emit);
	} catch (error) {
		if (io.signal.aborted || error instanceof Aborted) {
			emit({ type: "aborted", id: record.id });
			return;
		}
		emit({ type: "failed", id: record.id, error: failureOf(error) });
	}
}

async function run(
	record: DownloadRecord,
	subtitleSources: NewDownload["subtitleSources"],
	{ disk, fetchSource, signal }: Parameters<typeof runDownload>[1],
	emit: (event: WorkerEvent) => void,
): Promise<void> {
	let lastPost = 0;
	const progress = (patch: Partial<DownloadRecord>) => {
		const now = Date.now();
		if (now - lastPost >= PROGRESS_INTERVAL_MS) {
			lastPost = now;
			emit({ type: "progress", id: record.id, patch });
		}
	};

	const saved = await loadPlan(disk);
	const plan: Plan = saved ?? {
		kind: "file",
		entry: "media",
		mimeType: null,
		files: [],
		done: [],
		viaProxy: false,
		subtitles: [],
		totalBytes: null,
	};
	// From the record, which outlives the plan: a resume sends them too.
	plan.requestHeaders = record.requestHeaders;
	const job: Job = { record, disk, fetchSource, plan, signal, progress };
	if (!saved) {
		await persist(signal, () => planDownload(job));
		plan.subtitles = await fetchSubtitles(job, subtitleSources);
	}
	const savePlan = planWriter(disk, plan);
	await savePlan();
	emit({
		type: "progress",
		id: record.id,
		patch: {
			kind: plan.kind,
			entry: plan.entry,
			mimeType: plan.mimeType,
			totalBytes: plan.totalBytes,
			filesTotal: plan.kind === "hls" ? plan.files.length : 1,
			subtitles: plan.subtitles,
		},
	});

	const bytes =
		plan.kind === "file"
			? await downloadFile(job)
			: await downloadSegments(job, savePlan);

	emit({
		type: "done",
		id: record.id,
		patch: {
			status: "done",
			error: null,
			bytes,
			totalBytes: plan.kind === "file" ? bytes : null,
			filesDone: plan.kind === "hls" ? plan.files.length : 1,
			completedAt: Date.now(),
		},
	});
}
