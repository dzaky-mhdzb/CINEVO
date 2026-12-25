import { describe, expect, it, vi } from "vitest";
import type { DiscoverPage } from "#lib/addons/discover-queries.js";
import type { MetaPreview } from "#lib/addons/types.js";
import { searchFiltersFrom } from "#lib/search/filters.js";
import { browseTitles } from "./browse.ts";

const title = (id: string, type = "movie", releaseInfo = "2024") =>
	({ id, type, name: id, releaseInfo }) as MetaPreview;

const page = (metas: MetaPreview[], sources: number): DiscoverPage => ({
	metas,
	cursor: {},
	done: true,
	sources,
});

const filters = (query = "") => searchFiltersFrom(new URLSearchParams(query));
const ids = (metas: MetaPreview[]) => metas.map((meta) => meta.id);

const rows = [
	{ metas: [title("a"), title("b", "movie", "1994")] },
	{ metas: [title("c", "series"), title("a")] },
];

describe("browseTitles", () => {
	it("shows the home rows' titles when nothing is asked", async () => {
		const metas = await browseTitles(filters(), {
			discover: async () => page([], 0),
			homeRows: async () => rows,
		});
		expect(ids(metas)).toEqual(["a", "c", "b"]);
	});

	it("narrows the home rows when no catalog takes the filters", async () => {
		const metas = await browseTitles(filters("released=older"), {
			discover: async () => page([], 0),
			homeRows: async () => rows,
		});
		expect(ids(metas)).toEqual(["b"]);
	});

	it("keeps to the catalogs that take the filters", async () => {
		const homeRows = vi.fn(async () => rows);
		const discover = vi.fn(async () =>
			page([title("x"), title("y", "movie", "1994")], 2),
		);
		// Neither title names its genre: the catalog asked was of it.
		const metas = await browseTitles(
			filters("type=movie&genre=Drama&released=recent"),
			{ discover, homeRows },
		);
		expect(ids(metas)).toEqual(["x"]);
		expect(discover).toHaveBeenCalledWith({
			type: "movie",
			genre: "Drama",
			released: "recent",
		});
		expect(homeRows).not.toHaveBeenCalled();
	});

	it("shows nothing when the catalogs asked have nothing", async () => {
		const metas = await browseTitles(filters("genre=Drama"), {
			discover: async () => page([], 1),
			homeRows: async () => rows,
		});
		expect(metas).toEqual([]);
	});
});
