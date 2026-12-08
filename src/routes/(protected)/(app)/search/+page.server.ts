import {
	discoverGenreChoices,
	discoverTitles,
	homeCatalogRows,
	searchAllCatalogs,
} from "#lib/addons/server.js";
import { searchFiltersFrom } from "#lib/search/filters.js";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ url }) => {
	const term = (url.searchParams.get("q") ?? "").trim();
	const filters = searchFiltersFrom(url.searchParams);

	// Both are streamed (unawaited) so typing stays responsive and navigation
	// never blocks on an addon. Resolving them here rather than in client
	// queries means results arrive with the page instead of after hydration
	// plus a round trip. `null` marks a failure : the page retries rather than
	// claiming there were no matches.
	return {
		term,
		results: term ? searchAllCatalogs(term).catch(() => null) : null,
		// With no query, a type, a genre or a release range asks the catalogs
		// for it (Discover-style) instead of narrowing the rows below.
		discover:
			!term &&
			(filters.type !== "all" || filters.genre || filters.released !== "any")
				? discoverTitles({
						type: filters.type,
						genre: filters.genre,
						released: filters.released,
					}).catch(() => null)
				: null,
		// The Genre filter's choices: what the catalogs can be asked for.
		genreChoices: discoverGenreChoices().catch(() => null),
		// Fallback rows for an empty query, or a query that matched nothing.
		browseRows: homeCatalogRows().catch(() => []),
	};
};
