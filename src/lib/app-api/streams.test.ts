import { describe, expect, it } from "vitest";
import type { ResolvedStream } from "#lib/watch/stream-format.js";
import { appStreams } from "./streams.ts";

function stream(over: Partial<ResolvedStream>): ResolvedStream {
	return {
		index: 0,
		url: "https://addon.example/play/1",
		externalUrl: null,
		notWebReady: false,
		name: "1080p",
		title: null,
		description: null,
		addonName: "AIOStreams",
		fileSize: null,
		infoHash: null,
		filename: null,
		bingeGroup: null,
		...over,
	};
}

describe("appStreams", () => {
	it("leaves out torrents and entries without a link", () => {
		expect(
			appStreams([
				stream({ url: null, name: "Releases in 12 days" }),
				stream({ url: null, infoHash: "a".repeat(40) }),
				stream({ url: null, externalUrl: "https://shop.example" }),
			]),
		).toEqual([]);
	});

	it("puts sources still to be fetched on debrid last, marked not ready", () => {
		const listed = appStreams([
			stream({ filename: "a.mkv", uncached: true }),
			stream({ filename: "b.mkv", debridDownload: true }),
			stream({ filename: "c.mkv" }),
		]);
		expect(listed.map(({ filename, ready }) => [filename, ready])).toEqual([
			["c.mkv", true],
			["a.mkv", false],
			["b.mkv", false],
		]);
	});

	it("says which ones look like another title", () => {
		const listed = appStreams([
			stream({ filename: "a.mkv" }),
			stream({ filename: "b.mkv", doubtful: true }),
		]);
		expect(listed.map(({ doubtful }) => doubtful)).toEqual([false, true]);
	});

	it("keeps a notWebReady link: a native player opens it", () => {
		expect(
			appStreams([
				stream({
					notWebReady: true,
					filename: "Film.2024.2160p.WEB-DL.DDP5.1.HEVC.mkv",
					fileSize: 4_000_000_000,
				}),
			])[0],
		).toMatchObject({
			quality: "4K",
			videoCodec: "HEVC",
			audioCodec: "DD+",
			sizeBytes: 4_000_000_000,
			headers: {},
		});
	});
});
