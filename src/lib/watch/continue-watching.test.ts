import { describe, expect, it } from "vitest";
import type { ProgressRecord } from "#lib/sync/types.js";
import { mergeResume, resumeName } from "./continue-watching.ts";
import type { ResumeRow } from "./watch-data.ts";

describe("resumeName", () => {
	it("takes the first candidate that is a real name", () => {
		expect(resumeName("tt1", "The Simpsons", "Simpsons")).toBe("The Simpsons");
	});

	it("skips a candidate that is only the content id", () => {
		expect(resumeName("tt1", "tt1", null, "The Simpsons")).toBe("The Simpsons");
	});

	it("falls back to the content id when nothing names it", () => {
		expect(resumeName("tt1", undefined, "", "tt1")).toBe("tt1");
	});
});

describe("mergeResume", () => {
	const HOUR = 3_600_000;
	const card = (over: Partial<ResumeRow>): ResumeRow => ({
		id: "show",
		type: "series",
		name: "The Show",
		poster: "p.jpg",
		background: null,
		logo: null,
		videoId: "show:1:1",
		season: 1,
		episode: 1,
		episodeTitle: "One",
		progress: 0.2,
		remainingMs: 0.8 * HOUR,
		lastWatched: 100,
		...over,
	});
	const watched = (over: Partial<ProgressRecord>): ProgressRecord => ({
		contentId: "show",
		contentType: "series",
		videoId: "show:1:1",
		season: 1,
		episode: 1,
		position: 0.5 * HOUR,
		duration: HOUR,
		progressKey: "show_s1e1",
		lastWatched: 200,
		...over,
	});

	it("moves a card to where another device left the episode since", () => {
		const { cards, behind } = mergeResume([card({})], [watched({})], 100);
		expect(cards).toEqual([
			card({ progress: 0.5, remainingMs: 0.5 * HOUR, lastWatched: 200 }),
		]);
		expect(behind).toBeNull();
	});

	it("keeps the load's card over a store that has yet to catch up", () => {
		const loaded = card({ progress: 0.7, lastWatched: 300 });
		expect(mergeResume([loaded], [watched({})], 300)).toEqual({
			cards: [loaded],
			behind: null,
		});
	});

	it("leads with the next episode of a show just finished one of", () => {
		const film = card({
			id: "film",
			type: "movie",
			videoId: "film",
			lastWatched: 150,
		});
		const next = card({
			videoId: "show:1:2",
			episode: 2,
			progress: 0,
			lastWatched: 200,
		});
		const progress = [
			watched({ position: HOUR }),
			watched({
				contentId: "film",
				contentType: "movie",
				videoId: "film",
				lastWatched: 150,
			}),
		];
		const { cards, behind } = mergeResume([next, film], progress, 200);
		expect(cards.map(({ videoId }) => videoId)).toEqual(["show:1:2", "film"]);
		expect(behind).toBeNull();
	});

	it("asks for a new load once an episode is finished past the last one", () => {
		const { cards, behind } = mergeResume(
			[card({})],
			[watched({ position: HOUR })],
			100,
		);
		expect(cards).toEqual([]);
		expect(behind).toBe("show:1:1@200");
	});

	it("shows a title started since at once, and asks for its name", () => {
		const { cards, behind } = mergeResume([], [watched({})], 100);
		expect(cards).toMatchObject([{ id: "show", name: "show", progress: 0.5 }]);
		expect(behind).toBe("show:1:1@200");
	});

	it("asks for nothing the load has already seen, nor for a finished film", () => {
		const film = watched({
			contentId: "film",
			contentType: "movie",
			videoId: "film",
			position: HOUR,
			lastWatched: 900,
		});
		expect(
			mergeResume([], [watched({ position: HOUR })], 200).behind,
		).toBeNull();
		expect(mergeResume([], [film], 200)).toEqual({ cards: [], behind: null });
	});

	it("takes a card cached before cards had a time as the older one", () => {
		const { lastWatched: _, ...old } = card({});
		const { cards } = mergeResume([old as ResumeRow], [watched({})], 200);
		expect(cards[0].progress).toBe(0.5);
	});
});
