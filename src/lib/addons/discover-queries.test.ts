import { describe, expect, it, vi } from "vitest";
import type { CatalogSource } from "./catalog-queries.ts";
import {
	discoverGenres,
	discoverPage,
	releasedYears,
} from "./discover-queries.ts";
import type { AddonRegistry } from "./registry.ts";

const GENRES = ["Action", "Comedy", "Drama", "Horror", "Thriller"];
const YEARS = ["2026", "2025", "2024", "2023", "2016", "2015", "1999"];

function catalog(
	type: string,
	id: string,
	options: string[],
	extra: Array<{ name: string; isRequired?: boolean }> = [],
) {
	return {
		addonId: "aio",
		addon: { manifest: { name: "AIO" } },
		catalog: {
			type,
			id,
			extra: [{ name: "genre", options }, ...extra],
		},
	};
}

const registry = {
	catalogs: () => [
		catalog("movie", "top", GENRES),
		catalog("movie", "rated", ["Horror", "Drama", "Crime", "War", "Family"]),
		catalog("series", "top", ["Comedy", "Drama", "Horror", "Reality", "News"]),
		catalog("anime", "popular", [...GENRES, "Mecha", "Shounen"]),
		catalog("anime", "trending", []),
		catalog("movie", "year", YEARS),
		catalog("series", "year", YEARS),
		// Not genre lists: a two-way switch, and a search-only catalog.
		catalog("movie", "trending", ["Day", "Week"]),
		catalog("movie", "search", GENRES, [{ name: "search", isRequired: true }]),
		catalog("Marvel", "mcu", GENRES),
	],
} as unknown as AddonRegistry;

interface Query {
	type: string;
	id: string;
	genre?: string;
	skip?: number;
}

/** Answers `pages` titles per source, `size` a page, named after the query. */
function source(size = 2, pages = 2) {
	const getCatalog = vi.fn(async (query: Query) => {
		const skip = query.skip ?? 0;
		const metas =
			skip >= size * pages
				? []
				: Array.from({ length: size }, (_, index) => ({
						id: `${query.id}-${query.genre}-${skip + index}`,
						type: query.type,
						name: "x",
					}));
		return {
			metas,
			from: { addonId: "aio", addon: { manifest: { name: "AIO" } } },
		};
	});
	return { client: { getCatalog } as unknown as CatalogSource, getCatalog };
}

const asked = (getCatalog: ReturnType<typeof vi.fn>) =>
	getCatalog.mock.calls.map(
		([query]) => `${query.type}/${query.id}/${query.genre}/${query.skip ?? 0}`,
	);

describe("discoverGenres", () => {
	it("lists what genre catalogs of the type can be asked for", () => {
		expect(discoverGenres(registry, "series")).toEqual([
			"Comedy",
			"Drama",
			"Horror",
			"News",
			"Reality",
		]);
		expect(discoverGenres(registry, "anime")).toContain("Mecha");
		expect(discoverGenres(registry, "movie")).toEqual([
			"Action",
			"Comedy",
			"Crime",
			"Drama",
			"Family",
			"Horror",
			"Thriller",
			"War",
		]);
	});

	it("leaves out years, switches and catalogs that need a search", () => {
		const all = discoverGenres(registry, "all");
		expect(all).not.toContain("2026");
		expect(all).not.toContain("Day");
		expect(all).toContain("Reality");
		expect(all).toContain("Shounen");
	});
});

describe("releasedYears", () => {
	const now = new Date("2026-12-08");
	it("covers the range newest first", () => {
		expect(releasedYears("recent", now)).toEqual([
			2026, 2025, 2024, 2023, 2022,
		]);
		expect(releasedYears("2010s", now)).toEqual([
			2019, 2018, 2017, 2016, 2015, 2014, 2013, 2012, 2011, 2010,
		]);
		expect(releasedYears("older", now)[0]).toBe(1999);
		expect(releasedYears("any", now)).toEqual([]);
	});
});

describe("discoverPage", () => {
	const now = new Date("2026-12-08");

	it("asks every catalog that offers the genre, for that genre", async () => {
		const { client, getCatalog } = source();
		const page = await discoverPage(
			client,
			registry,
			{ type: "all", genre: "Horror", released: "any" },
			{ now },
		);
		expect(asked(getCatalog).sort()).toEqual([
			"anime/popular/Horror/0",
			"movie/rated/Horror/0",
			"movie/top/Horror/0",
			"series/top/Horror/0",
		]);
		expect(page.sources).toBe(4);
		expect(page.metas).toHaveLength(8);
		expect(page.done).toBe(false);
	});

	it("keeps to the type picked", async () => {
		const { client, getCatalog } = source();
		await discoverPage(
			client,
			registry,
			{ type: "series", genre: "Horror", released: "any" },
			{ now },
		);
		expect(asked(getCatalog)).toEqual(["series/top/Horror/0"]);
	});

	it("takes turns between catalogs rather than one after another", async () => {
		const { client } = source();
		const page = await discoverPage(
			client,
			registry,
			{ type: "movie", genre: "Horror", released: "any" },
			{ now },
		);
		expect(page.metas.map((meta) => meta.id)).toEqual([
			"top-Horror-0",
			"rated-Horror-0",
			"top-Horror-1",
			"rated-Horror-1",
		]);
	});

	it("pages on from the cursor until every catalog runs out", async () => {
		const { client, getCatalog } = source();
		const filters = {
			type: "movie",
			genre: "Horror",
			released: "any",
		} as const;
		const first = await discoverPage(client, registry, filters, { now });
		const second = await discoverPage(client, registry, filters, {
			cursor: first.cursor,
			now,
		});
		expect(asked(getCatalog).slice(2).sort()).toEqual([
			"movie/rated/Horror/2",
			"movie/top/Horror/2",
		]);
		expect(second.done).toBe(false);
		const third = await discoverPage(client, registry, filters, {
			cursor: second.cursor,
			now,
		});
		expect(third.metas).toEqual([]);
		expect(third.done).toBe(true);
	});

	it("finishes a catalog that fails, and still shows the others", async () => {
		const { client, getCatalog } = source();
		getCatalog.mockImplementationOnce(async () => {
			throw new Error("rate limited");
		});
		const page = await discoverPage(
			client,
			registry,
			{ type: "movie", genre: "Horror", released: "any" },
			{ now },
		);
		expect(page.metas).toHaveLength(2);
		expect(Object.values(page.cursor)).toContain(-1);
	});

	it("asks the year catalogs for a release range, newest year first", async () => {
		const { client, getCatalog } = source();
		const page = await discoverPage(
			client,
			registry,
			{ type: "movie", genre: "", released: "recent" },
			{ now },
		);
		// Only the years the catalog lists: 2022 isn't one.
		expect(asked(getCatalog)).toEqual([
			"movie/year/2026/0",
			"movie/year/2025/0",
			"movie/year/2024/0",
			"movie/year/2023/0",
		]);
		expect(page.sources).toBe(4);
	});

	it("asks a type's plain catalogs when only the type is picked", async () => {
		const { client, getCatalog } = source();
		await discoverPage(
			client,
			registry,
			{ type: "anime", genre: "", released: "any" },
			{ now },
		);
		expect(asked(getCatalog)).toEqual([
			"anime/popular//0",
			"anime/trending//0",
		]);
	});

	it("falls back to plain catalogs for a range no year catalog covers", async () => {
		const { client, getCatalog } = source();
		const page = await discoverPage(
			client,
			registry,
			{ type: "anime", genre: "", released: "2010s" },
			{ now },
		);
		expect(page.sources).toBe(2);
		expect(asked(getCatalog)).toHaveLength(2);
	});

	it("has no source for a genre no catalog offers", async () => {
		const { client, getCatalog } = source();
		const page = await discoverPage(
			client,
			registry,
			{ type: "all", genre: "Western", released: "any" },
			{ now },
		);
		expect(page).toEqual({ metas: [], cursor: {}, done: true, sources: 0 });
		expect(getCatalog).not.toHaveBeenCalled();
	});
});
