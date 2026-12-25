import type { Meta } from "#lib/addons/index.js";
import { parseVideoId, playOrder } from "./playback-context.ts";

/** What a source says it is: its file name and the addon's own words for it. */
export interface SourceWords {
	filename: string | null;
	name: string | null;
	title: string | null;
	description: string | null;
}

/** A title and its other names, where an addon gives them. */
export type NamedMeta = Pick<Meta, "name" | "videos"> & { aliases?: unknown };

/** Lowercase words, without accents, apostrophes or punctuation. */
function plain(text: string): string {
	return text
		.normalize("NFKD")
		.replace(/[\p{M}'’`]/gu, "")
		.toLowerCase()
		.replace(/&/g, " and ")
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();
}

/** "Frieren: Beyond Journey's End" is also released as just "Frieren". */
function namesOf(meta: NamedMeta): string[] {
	const aliases = Array.isArray(meta.aliases) ? meta.aliases : [];
	const names = [meta.name, ...aliases]
		.filter((name): name is string => typeof name === "string")
		.flatMap((name) => [name, ...name.split(/\s*[:–—]\s*|\s+-\s+/)])
		.map((name) => plain(name).replace(/^the /, ""));
	return [...new Set(names)].filter((name) => /[\p{L}\p{N}]{2}/u.test(name));
}

/** Short names have to stand as words ("It"); longer ones may be run together. */
function mentions(words: string, name: string): boolean {
	const joined = name.replaceAll(" ", "");
	return (
		` ${words} `.includes(` ${name} `) ||
		(joined.length >= 6 && words.replaceAll(" ", "").includes(joined))
	);
}

const SEASON_EPISODE = /s\d{1,2}[\s._-]*e\d|\b\d{1,2}x\d{2}/i;

/** "Show - 0595 (BD).mkv", and "Show Dub 895.mp4": last, but for tags in brackets. */
const EPISODE_NUMBERS = [
	/\s-\s(\d{2,4})(?:v\d+)?(?=[\s.[(]|$)/g,
	/(?<!\b(?:season|part|cour|vol|volume))[\s_](\d{1,4})(?:v\d+)?(?=[\s_]*(?:[[(].*)?\.\w{2,4}$)/gi,
];
const RESOLUTIONS = [360, 480, 540, 576, 720, 1080, 1440, 2160];

function isEpisodeNumber(number: number): boolean {
	const isYear = number >= 1900 && number <= 2099;
	return !(isYear || RESOLUTIONS.includes(number));
}

/**
 * Whether a file numbered without a season ("One Piece - 0595") is another
 * episode than the one asked for, which such files count from the start.
 */
function isOtherEpisode(filename: string, wanted: readonly number[]): boolean {
	if (wanted.length === 0 || SEASON_EPISODE.test(filename)) {
		return false;
	}
	const numbers = EPISODE_NUMBERS.flatMap((pattern) => [
		...filename.matchAll(pattern),
	])
		.map((match) => Number(match[1]))
		.filter(isEpisodeNumber);
	return (
		numbers.length > 0 && !numbers.some((number) => wanted.includes(number))
	);
}

/** The numbers an episode goes by: within its season, and from the start. */
function numbersOf(meta: NamedMeta, type: string, id: string): number[] {
	const { season, episode } = parseVideoId(type, id);
	if (!(season && episode)) {
		return [];
	}
	const fromStart = playOrder(meta.videos).findIndex(
		(video) => video.season === season && video.episode === episode,
	);
	if (fromStart < 0) {
		return season === 1 ? [episode] : [];
	}
	return [episode, fromStart + 1];
}

/**
 * Marks the sources that look like something else. A search behind an addon
 * can answer with other titles (Frieren for One Piece) or other episodes, and
 * list them first. One that never names the title may still be it under a name
 * nobody told us, so these are only marked, and by name only when others do
 * carry it.
 */
export function doubtful(
	sources: readonly SourceWords[],
	meta: NamedMeta,
	video: { type: string; id: string },
): boolean[] {
	const names = namesOf(meta);
	const numbers = numbersOf(meta, video.type, video.id);
	const named = sources.map((source) => {
		const words = plain(
			[source.filename, source.name, source.title, source.description].join(
				" ",
			),
		);
		return names.some((name) => mentions(words, name));
	});
	const anyNamed = named.includes(true);
	return sources.map(
		(source, i) =>
			(anyNamed && !named[i]) || isOtherEpisode(source.filename ?? "", numbers),
	);
}
