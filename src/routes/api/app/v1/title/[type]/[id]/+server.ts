import { requireProfile, titleMeta } from "#lib/addons/server.js";
import { refuse, reply } from "#lib/app-api/respond.js";
import { CACHE } from "#lib/services/index.js";
import { profileData } from "#lib/userdata/server.js";
import {
	playOrder,
	resumeTarget,
	titleContentIds,
	titleProgressFor,
} from "#lib/watch/playback-context.js";
import { pullNextToAir, pullProgressRows } from "#lib/watch/watch-data.js";
import type { RequestHandler } from "./$types";

/** A title's page: its meta, what has been watched of it, and what to play next. */
export const GET: RequestHandler = async ({ fetch, locals, params }) => {
	requireProfile();
	const { type, id } = params;
	const data = profileData(locals, fetch);
	const [found, rows, library] = await Promise.all([
		titleMeta(type, id).catch(() => null),
		pullProgressRows(data).catch(() => []),
		data.library().catch(() => []),
	]);
	if (!found) {
		return refuse(404, "not_found");
	}
	const { meta } = found;
	const [history, nextToAir] = await Promise.all([
		data.historyOf(titleContentIds(type, id, meta.videos)).catch(() => []),
		pullNextToAir(meta, { cache: locals.services.get(CACHE) }).catch(
			() => null,
		),
	]);
	const progress = titleProgressFor(rows, type, id, {
		videos: meta.videos,
		history,
	});
	return reply({
		meta,
		progress,
		inLibrary: library.some((entry) => entry.contentId === id),
		resumeVideoId:
			type === "series"
				? (resumeTarget(playOrder(meta.videos), progress)?.id ?? null)
				: null,
		nextToAir,
	});
};
