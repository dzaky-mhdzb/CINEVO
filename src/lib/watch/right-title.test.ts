import { describe, expect, it } from "vitest";
import { doubtful, type NamedMeta } from "./right-title.ts";

const episodes = (season: number, count: number) =>
	Array.from({ length: count }, (_, i) => ({
		id: `tt1:${season}:${i + 1}`,
		title: "",
		released: "1999-10-20",
		season,
		episode: i + 1,
	}));

function marked(
	meta: Partial<NamedMeta> & { name: string },
	files: string[],
	id = "tt1",
): string[] {
	const sources = files.map((filename) => ({
		filename,
		name: null,
		title: null,
		description: null,
	}));
	const video = { type: id.includes(":") ? "series" : "movie", id };
	const marks = doubtful(sources, meta, video);
	return files.filter((_, i) => marks[i]);
}

describe("doubtful", () => {
	it("marks files that name another title", () => {
		expect(
			marked({ name: "One Piece" }, [
				"[LostYears] Frieren Beyond Journey's End - S01E01.mkv",
				"One-Punch.Man.S01E01.1080p.mkv",
				"One.Piece.S01E01.1080p.mkv",
				"[Group] OnePiece 01.mkv",
			]),
		).toEqual([
			"[LostYears] Frieren Beyond Journey's End - S01E01.mkv",
			"One-Punch.Man.S01E01.1080p.mkv",
		]);
	});

	it("knows a title by its short name, its aliases, and without accents or apostrophes", () => {
		expect(
			marked(
				{
					name: "Frieren: Beyond Journey's End",
					aliases: ["Sousou no Frieren"],
				},
				["Frieren.S01E01.mkv", "Beyond Journeys End 01.mkv"],
			),
		).toEqual([]);
		expect(
			marked({ name: "Pokémon" }, ["Pokemon.S01E01.mkv", "Naruto.mkv"]),
		).toEqual(["Naruto.mkv"]);
	});

	it("takes a short name only as a word of its own", () => {
		expect(marked({ name: "It" }, ["It.2017.mkv", "Titanic.mkv"])).toEqual([
			"Titanic.mkv",
		]);
	});

	it("marks none by name when no file has the name", () => {
		expect(
			marked({ name: "Attack on Titan" }, ["Shingeki no Kyojin - 01.mkv"]),
		).toEqual([]);
	});

	it("marks a file numbered as another episode, counting from the start too", () => {
		const meta = {
			name: "One Piece",
			videos: [...episodes(1, 8), ...episodes(2, 22)],
		};
		const files = [
			"One Piece - 0595 (BD 1080p).mkv",
			"One Piece - 508 v2 [F-R].mkv",
			"One Piece English Dub 895.mp4",
			"One_Piece_7_[1080p].mkv",
			"One Piece English Dub 13.mp4",
			"One Piece Season 2.mkv",
			"One Piece 1080.mkv",
			"One Piece - 013 [1080p].mkv",
			"One Piece - 05.mkv",
			"One.Piece.S01E13.mkv",
		];
		expect(marked(meta, files, "tt1:2:5")).toEqual(files.slice(0, 4));
	});
});
