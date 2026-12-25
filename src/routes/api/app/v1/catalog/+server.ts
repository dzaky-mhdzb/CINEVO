import { catalogPage, requireProfile } from "#lib/addons/server.js";
import { refuse, reply } from "#lib/app-api/respond.js";
import type { RequestHandler } from "./$types";

/** One page of a catalog: `addon`, `type`, `id`, and `genre` / `skip`. */
export const GET: RequestHandler = async ({ url }) => {
	requireProfile();
	const query = url.searchParams;
	const type = query.get("type");
	const id = query.get("id");
	if (!(type && id)) {
		return refuse(400, "bad_request");
	}
	const skip = Number(query.get("skip"));
	const page = await catalogPage({
		addonId: query.get("addon") ?? undefined,
		type,
		id,
		genre: query.get("genre") || undefined,
		skip: Number.isInteger(skip) && skip > 0 ? skip : undefined,
	}).catch(() => null);
	return page ? reply({ metas: page.metas }) : refuse(502, "addon");
};
