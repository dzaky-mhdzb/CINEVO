import { getAddonClient, requireProfile } from "#lib/addons/server.js";
import { reply } from "#lib/app-api/respond.js";
import { pullSubtitles } from "#lib/watch/watch-data.js";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ params }) => {
	requireProfile();
	const { client } = await getAddonClient();
	return reply({
		subtitles: await pullSubtitles(client, params).catch(() => []),
	});
};
