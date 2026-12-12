import { describe, expect, it } from "vitest";
import {
	defaultSubtitlePick,
	orderSubtitleChoices,
	playbackSubtitles,
} from "./subtitles.ts";
import type { DownloadRecord } from "./types.ts";

const options = [
	{ lang: "fre", url: "f1" },
	{ lang: "eng", url: "e1" },
	{ lang: "fre", url: "f2" },
	{ lang: "en", url: "e2" },
	{ lang: "spa", url: "s1" },
	{ lang: "ger", url: "g1" },
];

const names: Record<string, string> = {
	fre: "French",
	eng: "English",
	en: "English",
	spa: "Spanish",
	ger: "German",
};
const name = (lang: string) => names[lang] ?? lang;

describe("orderSubtitleChoices", () => {
	it("puts the viewer's language first, then the rest by name, keeping each language's order", () => {
		expect(orderSubtitleChoices(options, "en", name).map((o) => o.url)).toEqual(
			["e1", "e2", "f1", "f2", "g1", "s1"],
		);
	});
});

describe("defaultSubtitlePick", () => {
	it("ticks the first one in the viewer's language, by its URL", () => {
		expect(defaultSubtitlePick(options, "en")).toEqual(["e1"]);
	});

	it("ticks nothing when that language isn't offered", () => {
		expect(defaultSubtitlePick(options, "ja")).toEqual([]);
	});
});

describe("playbackSubtitles", () => {
	it("points each kept subtitle at its local file", () => {
		const record = {
			id: "0b6c1f4e-8d2a-4c3b-9e7f-1a2b3c4d5e6f",
			subtitles: [{ lang: "en", sdh: true, file: "1.srt" }],
		} as DownloadRecord;
		expect(playbackSubtitles(record)).toEqual([
			{
				id: "download:0",
				lang: "en",
				url: "/offline-media/0b6c1f4e-8d2a-4c3b-9e7f-1a2b3c4d5e6f/subs/1.srt",
				addonName: "Downloaded",
				sdh: true,
			},
		]);
	});
});
