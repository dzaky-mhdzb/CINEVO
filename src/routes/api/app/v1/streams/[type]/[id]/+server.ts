import { getAddonClient, requireProfile } from "#lib/addons/server.js";
import { refuse, reply } from "#lib/app-api/respond.js";
import { appStreams } from "#lib/app-api/streams.js";
import { shapeStream } from "#lib/watch/watch-data.js";
import type { RequestHandler } from "./$types";

/** Every source the addons have for a video; `fresh=1` skips their caches. */
export const GET: RequestHandler = async ({ params, url }) => {
	requireProfile();
	const { client } = await getAddonClient();
	const { streams, errors } = await client.getStreams(
		params.type,
		params.id,
		url.searchParams.get("fresh") === "1",
	);
	const listed = appStreams(streams.map(shapeStream));
	return listed.length === 0 && errors.length > 0
		? refuse(502, "addon")
		: reply({ streams: listed });
};
