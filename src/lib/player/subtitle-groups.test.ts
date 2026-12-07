import { describe, expect, it } from "vitest";
import { groupSubtitles, searchSubtitleGroups } from "./subtitle-groups.ts";
import type { SubtitleOption } from "./types.ts";

const track = (key: string, lang: string, name: string): SubtitleOption => ({
	key,
	lang,
	name,
	url: `https://subs.example/${key}.srt`,
	addonName: "OpenSubtitles",
});

const options = [
	track("a", "spa", "Spanish"),
	track("b", "eng", "English"),
	track("c", "fre", "French"),
	track("d", "eng", "English"),
];

describe("groupSubtitles", () => {
	it("groups by language and keeps addon order inside a group", () => {
		const groups = groupSubtitles(options, "");
		expect(groups.map((group) => group.name)).toEqual([
			"English",
			"French",
			"Spanish",
		]);
		expect(groups[0].options.map((option) => option.key)).toEqual(["b", "d"]);
	});

	it("puts the preferred language first", () => {
		expect(groupSubtitles(options, "fre")[0].name).toBe("French");
		expect(groupSubtitles(options, "es")[0].name).toBe("Spanish");
	});

	it("is empty with no tracks", () => {
		expect(groupSubtitles([], "eng")).toEqual([]);
	});
});

describe("searchSubtitleGroups", () => {
	const groups = groupSubtitles(
		[
			track("a", "bul", "Bulgarian"),
			track("b", "eng", "English"),
			track("c", "eng", "English"),
			track("d", "hun", "Hungarian"),
			track("e", "ind", "Indonesian"),
			track("f", "pt-BR", "Portuguese (Brazil)"),
			track("g", "ben", "Bengali"),
		],
		"",
	);
	const names = (query: string) =>
		searchSubtitleGroups(groups, query).map((group) => group.name);

	it("keeps the languages whose name starts with the query, tracks and all", () => {
		expect(names("eng")).toEqual(["English"]);
		expect(searchSubtitleGroups(groups, "ENG")[0].options).toHaveLength(2);
	});

	it("doesn't match letters scattered through other names", () => {
		expect(names("eng")).not.toContain("Bulgarian");
		expect(names("eng")).not.toContain("Hungarian");
		expect(names("eng")).not.toContain("Bengali");
	});

	it("matches a later word of the name and the language code", () => {
		expect(names("braz")).toEqual(["Portuguese (Brazil)"]);
		expect(names("pt-br")).toEqual(["Portuguese (Brazil)"]);
		expect(names("ind")).toEqual(["Indonesian"]);
	});

	it("keeps every group for an empty query, and none for no match", () => {
		expect(names("  ")).toHaveLength(groups.length);
		expect(names("xyz")).toEqual([]);
	});
});
