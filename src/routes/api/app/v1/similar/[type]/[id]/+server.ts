import {
	requireProfile,
	similarToTitle,
	titleMeta,
} from "#lib/addons/server.js";
import { reply } from "#lib/app-api/respond.js";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params }) => {
	requireProfile();
	const { type, id } = params;
	const found = await titleMeta(type, id).catch(() => null);
	const similar = found
		? await similarToTitle(type, id, found.meta.genres ?? []).catch(() => null)
		: null;
	return reply({ metas: similar?.metas ?? [] });
};
