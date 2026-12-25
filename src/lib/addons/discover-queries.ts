import { pooledMap } from "#lib/core/pool.js";
import type { CatalogSource } from "./catalog-queries.ts";
import type { AddonRegistry, CatalogRef } from "./registry.ts";
import type { CatalogDef, MetaPreview } from "./types.ts";

/**
 * The search page's filters as catalog requests: a genre asks the catalogs
 * that offer it, a release range asks the year catalogs ("New", "Year"), a
 * type alone asks that type's catalogs, so the page shows what the addons
 * hold rather than only what one page of the home rows already had. Pure,
 * client injected : `server.ts` wraps it.
 */

/** "anime" is a catalog type (Kitsu's): its titles are typed movie / series. */
export type DiscoverType = "all" | "movie" | "series" | "anime";
const TYPES_IN_ALL = new Set(["movie", "series", "anime"]);
export type DiscoverReleased = "any" | "recent" | "2010s" | "2000s" | "older";

export interface DiscoverFilters {
	type: DiscoverType;
	genre: string;
	released: DiscoverReleased;
}

/**
 * Where each source's next page starts, by source key: absent is the first
 * page, -1 a source that has nothing more.
 */
export type DiscoverCursor = Record<string, number>;

export interface DiscoverPage {
	metas: MetaPreview[];
	cursor: DiscoverCursor;
	/** Every source has run out. */
	done: boolean;
	/** How many catalogs could answer these filters; 0 when none can. */
	sources: number;
}

/** One catalog asked for one genre value (a genre, or a year). */
interface Source {
	key: string;
	addonId: string;
	type: string;
	id: string;
	genre: string;
}

const YEAR = /^\d{4}$/;
/** Catalogs asked per page: a genre's few catalogs at once, years in waves. */
const SOURCES_PER_PAGE = 8;
const DISCOVER_CONCURRENCY = 8;
/** Years of a range asked before "Load more" moves on to older ones. */
const MAX_YEARS = 10;

function genreOptions(catalog: CatalogDef): string[] {
	return (
		catalog.extra?.find((entry) => entry.name === "genre")?.options ??
		catalog.genres ??
		[]
	);
}

function requiredExtras(catalog: CatalogDef): string[] {
	return [
		...(catalog.extraRequired ?? []),
		...(catalog.extra ?? [])
			.filter((entry) => entry.isRequired)
			.map((entry) => entry.name),
	];
}

/** Needs nothing but a genre to answer: no search term, no id list. */
const askableByGenre = (catalog: CatalogDef) =>
	requiredExtras(catalog).every((name) => name === "genre");

const isYearList = (options: readonly string[]) =>
	options.length > 0 &&
	options.filter((option) => YEAR.test(option)).length / options.length >= 0.8;

/** Genres nearly every genre list has, whatever else it offers. */
const CORE_GENRES = new Set(
	[
		"action",
		"adventure",
		"comedy",
		"crime",
		"drama",
		"fantasy",
		"horror",
		"mystery",
		"romance",
		"thriller",
	].map((genre) => genre.toLowerCase()),
);

/**
 * Genre choices that read as genres, told by sharing a few common ones: not
 * years, a two-way switch (trending's Day / Week) or a list of languages.
 */
const isGenreList = (options: readonly string[]) =>
	options.filter((option) => CORE_GENRES.has(option.toLowerCase())).length >= 3;

const anyCatalog = () => true;

function catalogsOf(
	registry: AddonRegistry,
	type: DiscoverType,
	kind: (options: readonly string[]) => boolean,
): CatalogRef[] {
	return registry
		.catalogs()
		.filter(
			({ catalog }) =>
				(type === "all"
					? TYPES_IN_ALL.has(catalog.type)
					: catalog.type === type) &&
				askableByGenre(catalog) &&
				kind(genreOptions(catalog)),
		);
}

/** Every genre some catalog of `type` can be asked for, for the Genre filter. */
export function discoverGenres(
	registry: AddonRegistry,
	type: DiscoverType,
): string[] {
	return [
		...new Set(
			catalogsOf(registry, type, isGenreList).flatMap(({ catalog }) =>
				genreOptions(catalog),
			),
		),
	].sort((a, b) => a.localeCompare(b));
}

/** The years a release range covers, newest first. */
export function releasedYears(
	released: DiscoverReleased,
	now = new Date(),
): number[] {
	const range = (from: number, to: number) =>
		Array.from({ length: to - from + 1 }, (_, index) => to - index);
	const year = now.getFullYear();
	switch (released) {
		case "recent":
			return range(year - 4, year);
		case "2010s":
			return range(2010, 2019);
		case "2000s":
			return range(2000, 2009);
		case "older":
			return range(1900, 1999);
		default:
			return [];
	}
}

const sourceKey = (ref: CatalogRef, genre: string) =>
	`${ref.addonId}|${ref.catalog.type}|${ref.catalog.id}|${genre}`;

const toSource = (ref: CatalogRef, genre: string): Source => ({
	key: sourceKey(ref, genre),
	addonId: ref.addonId,
	type: ref.catalog.type,
	id: ref.catalog.id,
	genre,
});

/** The type's catalogs that answer with nothing asked: its plain lists. */
const plainCatalogs = (registry: AddonRegistry, type: DiscoverType) =>
	catalogsOf(registry, type, anyCatalog)
		.filter(({ catalog }) => requiredExtras(catalog).length === 0)
		.map((ref) => toSource(ref, ""));

/**
 * The catalogs these filters ask, in the order they are asked: a genre's
 * catalogs; else, newest year first, each year catalog that lists the year;
 * else (a type with no year catalogs, or a type alone) the type's plain
 * catalogs, which the page narrows to the range itself.
 */
function sourcesFor(
	registry: AddonRegistry,
	filters: DiscoverFilters,
	now: Date,
): Source[] {
	if (filters.genre) {
		return catalogsOf(registry, filters.type, isGenreList)
			.filter(({ catalog }) => genreOptions(catalog).includes(filters.genre))
			.map((ref) => toSource(ref, filters.genre));
	}
	const yearCatalogs = catalogsOf(registry, filters.type, isYearList);
	const years = releasedYears(filters.released, now)
		.map(String)
		.filter((year) =>
			yearCatalogs.some(({ catalog }) => genreOptions(catalog).includes(year)),
		)
		.slice(0, MAX_YEARS);
	if (years.length > 0) {
		return years.flatMap((year) =>
			yearCatalogs
				.filter(({ catalog }) => genreOptions(catalog).includes(year))
				.map((ref) => toSource(ref, year)),
		);
	}
	return filters.type === "all" ? [] : plainCatalogs(registry, filters.type);
}

/** Takes one title from each list in turn, so no one catalog fills the page. */
export function interleave(lists: MetaPreview[][]): MetaPreview[] {
	const out: MetaPreview[] = [];
	const longest = Math.max(0, ...lists.map((list) => list.length));
	for (let index = 0; index < longest; index++) {
		for (const list of lists) {
			if (index < list.length) {
				out.push(list[index]);
			}
		}
	}
	return out;
}

/**
 * One page of what the addons hold for `filters`, from `cursor` on (none:
 * the first page; `now` dates "recent"). Asks the sources furthest behind first, so a genre's
 * catalogs move together and a range's years come in waves. A source that
 * fails or answers nothing is finished; titles are de-duped by `type:id`
 * within the page (the caller de-dupes across pages).
 */
export async function discoverPage(
	client: CatalogSource,
	registry: AddonRegistry,
	filters: DiscoverFilters,
	{
		cursor = {},
		now = new Date(),
	}: { cursor?: DiscoverCursor; now?: Date } = {},
): Promise<DiscoverPage> {
	const sources = sourcesFor(registry, filters, now);
	const next: DiscoverCursor = { ...cursor };
	const open = sources
		.filter((source) => (cursor[source.key] ?? 0) >= 0)
		.sort((a, b) => (cursor[a.key] ?? 0) - (cursor[b.key] ?? 0))
		.slice(0, SOURCES_PER_PAGE);

	const lists = await pooledMap(open, DISCOVER_CONCURRENCY, async (source) => {
		const skip = cursor[source.key] ?? 0;
		const metas = await client
			.getCatalog(
				{
					type: source.type,
					id: source.id,
					genre: source.genre,
					skip: skip || undefined,
				},
				source.addonId,
			)
			.then((result) => result?.metas ?? [])
			.catch(() => [] as MetaPreview[]);
		next[source.key] = metas.length > 0 ? skip + metas.length : -1;
		return metas;
	});

	const seen = new Set<string>();
	const metas = interleave(lists).filter((meta) => {
		const key = `${meta.type}:${meta.id}`;
		if (seen.has(key)) {
			return false;
		}
		seen.add(key);
		return true;
	});
	return {
		metas,
		cursor: next,
		done: sources.every((source) => next[source.key] === -1),
		sources: sources.length,
	};
}
