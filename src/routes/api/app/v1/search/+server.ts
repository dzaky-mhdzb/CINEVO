import {
	discoverGenreChoices,
	discoverTitles,
	homeCatalogRows,
	requireProfile,
	searchAllCatalogs,
} from "#lib/addons/server.js";
import { browseTitles } from "#lib/app-api/browse.js";
import { refuse, reply } from "#lib/app-api/respond.js";
import { activeSearchFilters, searchFiltersFrom } from "#lib/search/filters.js";
import type { RequestHandler } from "./$types";

/** `q` searches every catalog; without it, `type` / `genre` / `released` browse them. */
export const GET: RequestHandler = async ({ url }) => {
	requireProfile();
	const term = (url.searchParams.get("q") ?? "").trim();
	try {
		if (term) {
			return reply(await searchAllCatalogs(term));
		}
		const filters = searchFiltersFrom(url.searchParams);
		const [metas, genres] = await Promise.all([
			browseTitles(filters, {
				discover: discoverTitles,
				homeRows: homeCatalogRows,
			}),
			discoverGenreChoices(),
		]);
		// Nothing at all with no filter on: the catalogs didn't answer.
		if (metas.length === 0 && activeSearchFilters(filters) === 0) {
			return refuse(502, "addon");
		}
		return reply({ metas, genres: genres[filters.type] });
	} catch {
		return refuse(502, "addon");
	}
};
