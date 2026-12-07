import { getLocale, m } from "#lib/i18n/index.js";
import { languageName } from "#lib/player/format.js";
import type { MkvTextTrack } from "#lib/player/mkv-text.js";
import { subtitleKeys } from "#lib/player/subtitles.js";
import type { SubtitleOption, SubtitleTrack } from "#lib/player/types.js";
import { createSubtitleTracks } from "./subtitle-tracks.svelte.ts";

export const isSubtitleKind = (track: TextTrack): boolean =>
	track.kind === "subtitles" || track.kind === "captions";

interface EmbeddedTrack {
	option: SubtitleOption;
	track: TextTrack;
}

// Text tracks the stream carries itself (HLS renditions, a file's own, the remux path's), keyed per TextTrack.
function createEmbeddedTracks(video: () => HTMLVideoElement | null) {
	const embeddedKeys = new WeakMap<TextTrack, string>();
	let embeddedCount = 0;
	let embedded = $state.raw<EmbeddedTrack[]>([]);

	function embeddedEntry(track: TextTrack): EmbeddedTrack {
		let key = embeddedKeys.get(track);
		if (!key) {
			embeddedCount += 1;
			key = `embedded:${embeddedCount}`;
			embeddedKeys.set(track, key);
		}
		return {
			track,
			option: {
				key,
				lang: track.language,
				url: "",
				name: track.language
					? languageName(track.language, getLocale())
					: m.player_subtitle_embedded(),
				addonName: track.label || undefined,
				embedded: true,
			},
		};
	}

	$effect(() => {
		const element = video();
		if (!element) {
			return;
		}
		const list = element.textTracks;
		const sync = () => {
			const ours = new Set(
				Array.from(
					element.querySelectorAll<HTMLTrackElement>("track[data-addon]"),
					(node) => node.track,
				),
			);
			embedded = Array.from(list)
				.filter((track) => isSubtitleKind(track) && !ours.has(track))
				.map(embeddedEntry);
		};
		sync();
		list.addEventListener("addtrack", sync);
		list.addEventListener("removetrack", sync);
		return () => {
			list.removeEventListener("addtrack", sync);
			list.removeEventListener("removetrack", sync);
			embedded = [];
		};
	});

	return {
		get list() {
			return embedded;
		},
		keyOf: (track: TextTrack) => embeddedKeys.get(track) ?? null,
	};
}

const FILE_PREFIX = "file:";
const FILE_TRACK_WAIT_MS = 15_000;

/** The TextTrack the fix made for `file`: matched by language and name, in order. */
function madeFor(
	video: HTMLVideoElement | null,
	files: MkvTextTrack[],
	file: MkvTextTrack,
): TextTrack | null {
	const like = (language: string, name: string) =>
		language === file.language && name === file.name;
	const nth = files
		.filter((track) => like(track.language, track.name))
		.indexOf(file);
	return (
		Array.from(video?.textTracks ?? [])
			.filter((track) => isSubtitleKind(track))
			.filter((track) => like(track.language, track.label))[nth] ?? null
	);
}

/** Resolves true once `found()` gives a track, re-checked on every added track. */
function whenTrackAdded(
	video: HTMLVideoElement | null,
	found: () => TextTrack | null,
): Promise<TextTrack | null> {
	const list = video?.textTracks;
	if (!list || found()) {
		return Promise.resolve(found());
	}
	return new Promise((resolve) => {
		const done = (track: TextTrack | null) => {
			clearTimeout(timer);
			list.removeEventListener("addtrack", check);
			resolve(track);
		};
		const check = () => {
			const track = found();
			if (track) {
				done(track);
			}
		};
		const timer = setTimeout(() => done(null), FILE_TRACK_WAIT_MS);
		list.addEventListener("addtrack", check);
	});
}

/**
 * A Matroska file's own text subtitles while it plays as is: listed from its
 * header (`<video>` shows none of them), and opened by switching the player to
 * the in-browser fix, which reads them as it plays.
 */
function createFileTracks(deps: {
	video: () => HTMLVideoElement | null;
	fileTracks?: () => MkvTextTrack[];
	openFileTracks?: () => Promise<boolean>;
	hidden: () => boolean;
}) {
	// A file track's TextTrack once the fix made it.
	const opened = new Map<string, TextTrack>();
	const options = $derived<SubtitleOption[]>(
		deps.hidden()
			? []
			: (deps.fileTracks?.() ?? []).map((track) => ({
					key: `${FILE_PREFIX}${track.number}`,
					lang: track.language,
					url: "",
					name:
						track.language && track.language !== "und"
							? languageName(track.language, getLocale())
							: m.player_subtitle_embedded(),
					addonName: track.name || undefined,
					embedded: true,
					onDemand: true,
				})),
	);

	async function open(key: string): Promise<boolean> {
		const files = deps.fileTracks?.() ?? [];
		const file = files.find((track) => `${FILE_PREFIX}${track.number}` === key);
		if (!(file && deps.openFileTracks && (await deps.openFileTracks()))) {
			return false;
		}
		const video = deps.video();
		const track = await whenTrackAdded(video, () =>
			madeFor(video, files, file),
		);
		if (track) {
			opened.set(key, track);
		}
		return track !== null;
	}

	return {
		get options() {
			return options;
		},
		owns: (key: string) => key.startsWith(FILE_PREFIX),
		open,
		textTrack: (key: string) => opened.get(key) ?? null,
	};
}

/**
 * The list of subtitle tracks on offer, and their WebVTT blobs resolved on
 * demand. `<track>` elements themselves stay in the caller's template (they
 * must be children of `<video>`), so this only exposes `options` / `ready` /
 * `failed` for that loop to render from, plus `resolve` to fetch one.
 * The stream's own text tracks are listed first. A Matroska file played
 * as is shows none of its own (`<video>` doesn't read them): those are listed
 * from its header (`fileTracks`), and picking one has the player switch to the
 * in-browser fix (`openFileTracks`), which reads them as it plays.
 */
export function createSubtitleCatalog(deps: {
	tracks: () => SubtitleTrack[];
	video: () => HTMLVideoElement | null;
	fileTracks?: () => MkvTextTrack[];
	openFileTracks?: () => Promise<boolean>;
}) {
	const addonOptions = $derived.by(() => {
		const tracks = deps.tracks();
		const keys = subtitleKeys(tracks);
		return tracks.map((track, index) => ({
			...track,
			key: keys[index],
			name: languageName(track.lang, getLocale()),
		}));
	});

	// Subtitle files are fetched + converted to WebVTT in the browser, on
	// demand : never proxied through the server.
	const subs = createSubtitleTracks(() => addonOptions);

	const embedded = createEmbeddedTracks(deps.video);

	// Gone once the stream shows tracks of its own: the fix has them by then.
	const files = createFileTracks({
		video: deps.video,
		fileTracks: deps.fileTracks,
		openFileTracks: deps.openFileTracks,
		hidden: () => embedded.list.length > 0,
	});

	const options = $derived<SubtitleOption[]>([
		...embedded.list.map((entry) => entry.option),
		...files.options,
		...addonOptions,
	]);

	function textTrack(key: string): TextTrack | null {
		if (files.owns(key)) {
			return files.textTrack(key);
		}
		const found = embedded.list.find((entry) => entry.option.key === key);
		if (found) {
			return found.track;
		}
		const tracks = Array.from(deps.video()?.textTracks ?? []);
		return (
			tracks.find((track) => track.label === key && !embedded.keyOf(track)) ??
			null
		);
	}

	function keyOf(track: TextTrack): string | null {
		return (
			embedded.keyOf(track) ??
			(addonOptions.some((option) => option.key === track.label)
				? track.label
				: null)
		);
	}

	return {
		get options() {
			return options;
		},
		get ready() {
			return subs.ready;
		},
		get failed() {
			return subs.failed;
		},
		resolve: (key: string) =>
			files.owns(key)
				? files.open(key)
				: embedded.list.some((entry) => entry.option.key === key)
					? Promise.resolve(true)
					: subs.resolve(key),
		textTrack,
		keyOf,
	};
}

export type SubtitleCatalog = ReturnType<typeof createSubtitleCatalog>;
