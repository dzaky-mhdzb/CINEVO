import type { HomeRow } from "#lib/addons/catalog-queries.js";
import {
	type DiscoverFilters,
	type DiscoverPage,
	interleave,
} from "#lib/addons/discover-queries.js";
import type { MetaPreview } from "#lib/addons/types.js";
import {
	matchesSearchFilters,
	type SearchFilters,
} from "#lib/search/filters.js";

interface Catalogs {
	discover: (filters: DiscoverFilters) => Promise<DiscoverPage>;
	homeRows: () => Promise<Pick<HomeRow, "metas">[]>;
}

/**
 * What the search screen shows with nothing typed, as the site does: what the
 * catalogs hold for the filters, else (no filter, or none a catalog can be
 * asked for) the home rows, narrowed to them.
 */
export async function browseTitles(
	filters: SearchFilters,
	{ discover, homeRows }: Catalogs,
): Promise<MetaPreview[]> {
	const { type, genre, released } = filters;
	const page = await discover({ type, genre, released });
	const asked = page.sources > 0;
	const metas = asked
		? page.metas
		: interleave((await homeRows()).map((row) => row.metas));
	// A catalog already applied the type and the genre, which its titles may
	// not name. A year catalog strays a year, and a plain one has them all.
	const narrow = asked
		? { ...filters, type: "all" as const, genre: "" }
		: filters;
	const seen = new Set<string>();
	return metas.filter((meta) => {
		const key = `${meta.type}:${meta.id}`;
		if (seen.has(key) || !matchesSearchFilters(meta, narrow)) {
			return false;
		}
		seen.add(key);
		return true;
	});
}
