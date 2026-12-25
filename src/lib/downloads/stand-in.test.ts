import { describe, expect, it } from "vitest";
import { isStandInClip } from "./stand-in.ts";

const film = {
	url: "https://cdn.example/film.mkv",
	contentType: "video/x-matroska",
	totalBytes: 4_000_000_000,
	expectedBytes: 4_000_000_000,
};

describe("isStandInClip", () => {
	it("passes a film, with or without a named size", () => {
		expect(isStandInClip(film)).toBe(false);
		expect(isStandInClip({ ...film, expectedBytes: null })).toBe(false);
		expect(isStandInClip({ ...film, totalBytes: null })).toBe(false);
	});

	it("knows AIOStreams' clips by where the link lands", () => {
		for (const name of ["downloading", "429", "no_matching_file"]) {
			expect(
				isStandInClip({
					url: `https://aio.example/static/${name}.mp4`,
					contentType: null,
					totalBytes: null,
				}),
			).toBe(true);
		}
		expect(
			isStandInClip({ ...film, url: "https://cdn.example/static/film.mp4" }),
		).toBe(false);
	});

	it("refuses a tiny MP4, and a file far smaller than the addon said", () => {
		expect(
			isStandInClip({
				url: "https://proxy.example/x",
				contentType: "video/mp4",
				totalBytes: 29_947,
			}),
		).toBe(true);
		expect(isStandInClip({ ...film, totalBytes: 5_000_000 })).toBe(true);
	});
});
