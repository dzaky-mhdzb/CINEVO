/**
 * The search page's filters. With a query they narrow its results. Without
 * one, a genre or a release range asks the catalogs for it (see
 * `#lib/addons/discover-queries.ts`) and the rest narrows what they send.
 * They live in the URL (`?type=&genre=&released=&rating=`) like the library's.
 */

export const SEARCH_TYPES = ["all", "movie", "series", "anime"] as const;
export const SEARCH_RELEASES = [
	"any",
	"recent",
	"2010s",
	"2000s",
	"older",
] as const;
export const SEARCH_RATINGS = ["any", "6", "7", "8"] as const;

export interface SearchFilters {
	type: (typeof SEARCH_TYPES)[number];
	genre: string;
	released: (typeof SEARCH_RELEASES)[number];
	rating: (typeof SEARCH_RATINGS)[number];
}

interface Filterable {
	id?: string;
	type: string;
	genres?: string[];
	releaseInfo?: string;
	imdbRating?: string | number;
	anime?: boolean;
}

function pick<T extends string>(options: readonly T[], raw: string | null): T {
	return options.find((option) => option === raw) ?? options[0];
}

export function searchFiltersFrom(params: {
	get: (name: string) => string | null;
}): SearchFilters {
	return {
		type: pick(SEARCH_TYPES, params.get("type")),
		genre: params.get("genre") ?? "",
		released: pick(SEARCH_RELEASES, params.get("released")),
		rating: pick(SEARCH_RATINGS, params.get("rating")),
	};
}

export function activeSearchFilters(filters: SearchFilters): number {
	return (
		Number(filters.type !== "all") +
		Number(filters.genre !== "") +
		Number(filters.released !== "any") +
		Number(filters.rating !== "any")
	);
}

/**
 * Anime by where it comes from: an anime catalog types its titles movie or
 * series, with an IMDb id where it has one, else Kitsu's, MyAnimeList's or
 * AniList's.
 */
export function isAnime(meta: Filterable): boolean {
	return (
		meta.anime === true ||
		meta.type === "anime" ||
		/^(kitsu|mal|anilist|anidb):/.test(meta.id ?? "")
	);
}

function releaseYear(meta: Filterable): number | null {
	const year = Number.parseInt(meta.releaseInfo ?? "", 10);
	return Number.isFinite(year) ? year : null;
}

function matchesType(meta: Filterable, type: SearchFilters["type"]): boolean {
	if (type === "all") {
		return true;
	}
	return type === "anime" ? isAnime(meta) : meta.type === type;
}

function matchesReleased(
	meta: Filterable,
	released: SearchFilters["released"],
	now: Date,
): boolean {
	if (released === "any") {
		return true;
	}
	const year = releaseYear(meta);
	if (year === null) {
		return false;
	}
	return {
		recent: year >= now.getFullYear() - 4,
		"2010s": year >= 2010 && year <= 2019,
		"2000s": year >= 2000 && year <= 2009,
		older: year < 2000,
	}[released];
}

/** A title missing the field a filter asks about doesn't pass that filter. */
export function matchesSearchFilters(
	meta: Filterable,
	filters: SearchFilters,
	now = new Date(),
): boolean {
	if (!matchesType(meta, filters.type)) {
		return false;
	}
	if (filters.genre && !meta.genres?.includes(filters.genre)) {
		return false;
	}
	if (!matchesReleased(meta, filters.released, now)) {
		return false;
	}
	return (
		filters.rating === "any" ||
		Number(meta.imdbRating) >= Number(filters.rating)
	);
}

/** Every genre among `metas`, for the Genre filter's choices. */
export function genresOf(metas: readonly Filterable[]): string[] {
	return [...new Set(metas.flatMap((meta) => meta.genres ?? []))].sort((a, b) =>
		a.localeCompare(b),
	);
}
