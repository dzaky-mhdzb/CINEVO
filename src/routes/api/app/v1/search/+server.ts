import {
	discoverGenreChoices,
	discoverTitles,
	requireProfile,
	searchAllCatalogs,
} from "#lib/addons/server.js";
import { refuse, reply } from "#lib/app-api/respond.js";
import { searchFiltersFrom } from "#lib/search/filters.js";
import type { RequestHandler } from "./$types";

/** `q` searches every catalog; without it, `type` / `genre` / `released` browse them. */
export const GET: RequestHandler = async ({ url }) => {
	requireProfile();
	const term = (url.searchParams.get("q") ?? "").trim();
	try {
		if (term) {
			return reply(await searchAllCatalogs(term));
		}
		const { type, genre, released } = searchFiltersFrom(url.searchParams);
		const [page, genres] = await Promise.all([
			discoverTitles({ type, genre, released }),
			discoverGenreChoices(),
		]);
		return reply({ metas: page.metas, genres: genres[type] });
	} catch {
		return refuse(502, "addon");
	}
};
