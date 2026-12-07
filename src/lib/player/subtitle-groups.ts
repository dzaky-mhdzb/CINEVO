import { languageKey } from "./audio-language.ts";
import type { SubtitleOption } from "./types.ts";

export interface SubtitleGroup {
	/** The language's display name, which is what the tracks are grouped by. */
	name: string;
	options: SubtitleOption[];
}

/**
 * The picker's tracks grouped by language: the viewer's preferred language
 * first, then the rest alphabetically. Addon order is kept inside a group, so
 * the first row of a language is the one its addon ranked best.
 */
export function groupSubtitles(
	options: readonly SubtitleOption[],
	preferredLanguage: string,
	locale = "en",
): SubtitleGroup[] {
	const groups = new Map<string, SubtitleGroup>();
	for (const option of options) {
		const group = groups.get(option.name);
		if (group) {
			group.options.push(option);
		} else {
			groups.set(option.name, { name: option.name, options: [option] });
		}
	}
	const wanted = languageKey(preferredLanguage);
	const preferred = (group: SubtitleGroup) =>
		wanted !== null && languageKey(group.options[0].lang) === wanted;
	return [...groups.values()].sort(
		(a, b) =>
			Number(preferred(b)) - Number(preferred(a)) ||
			a.name.localeCompare(b.name, locale),
	);
}

/**
 * The groups a search in the picker keeps: a language whose name has a word
 * starting with the query (`eng` → English, `braz` → Portuguese (Brazil)), or
 * whose tracks' code does (`ind`, `pt-br`). Whole groups, so a language keeps
 * its tracks; an empty query keeps them all.
 */
export function searchSubtitleGroups(
	groups: readonly SubtitleGroup[],
	query: string,
	locale = "en",
): SubtitleGroup[] {
	const wanted = query.trim().toLocaleLowerCase(locale);
	if (wanted === "") {
		return [...groups];
	}
	const words = (text: string) =>
		text.toLocaleLowerCase(locale).split(/[\s()[\],/-]+/u);
	return groups.filter(
		(group) =>
			group.name.toLocaleLowerCase(locale).startsWith(wanted) ||
			words(group.name).some((word) => word.startsWith(wanted)) ||
			group.options.some((option) =>
				option.lang.toLowerCase().startsWith(wanted),
			),
	);
}
