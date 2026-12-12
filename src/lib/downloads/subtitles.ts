import { languageMatches } from "#lib/player/format.js";
import { downloadFileUrl } from "./files.ts";
import type { DownloadRecord } from "./types.ts";

/** The most subtitles one download takes along (the desktop server's cap too). */
export const MAX_DOWNLOAD_SUBTITLES = 10;

/**
 * The subtitles offered when downloading: the viewer's language first, then
 * by language name. One language's options keep the addons' order.
 */
export function orderSubtitleChoices<T extends { lang: string }>(
	options: readonly T[],
	preferred: string,
	name: (lang: string) => string,
): T[] {
	const rank = (option: T) => (languageMatches(option.lang, preferred) ? 0 : 1);
	return options
		.map((option, index) => ({ option, index }))
		.sort(
			(a, b) =>
				rank(a.option) - rank(b.option) ||
				name(a.option.lang).localeCompare(name(b.option.lang)) ||
				a.index - b.index,
		)
		.map(({ option }) => option);
}

/**
 * Ticked to start with: the first one in the viewer's language, if any. A
 * choice is its URL: unique per title, where an addon's own id may repeat.
 */
export function defaultSubtitlePick<T extends { url: string; lang: string }>(
	options: readonly T[],
	preferred: string,
): string[] {
	const first = options.find((option) =>
		languageMatches(option.lang, preferred),
	);
	return first ? [first.url] : [];
}

/** Subtitles taken along, in the shape the player's subtitle list takes. */
export function playbackSubtitles(record: DownloadRecord) {
	return record.subtitles.map((subtitle, index) => ({
		id: `download:${index}`,
		lang: subtitle.lang,
		url: downloadFileUrl(record, subtitle.path ?? `subs/${subtitle.file}`),
		addonName: "Downloaded",
		sdh: subtitle.sdh,
	}));
}
