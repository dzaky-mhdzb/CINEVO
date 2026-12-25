import { requireProfile, titleMeta } from "#lib/addons/server.js";
import { reply } from "#lib/app-api/respond.js";
import { pullMediaSegments } from "#lib/player/segments-data.js";
import { CACHE } from "#lib/services/index.js";
import { pullShellSettings } from "#lib/settings/settings-data.js";
import { profileData } from "#lib/userdata/server.js";
import { parseVideoId } from "#lib/watch/playback-context.js";
import { pullPlaybackMeta, pullPlaybackResume } from "#lib/watch/watch-data.js";
import type { RequestHandler } from "./$types";

/** What the player shows around a video: headings, where to resume, what is next, the intro to skip. */
export const GET: RequestHandler = async ({ fetch, locals, params }) => {
	const { nuvio, profileId, accountKey } = requireProfile();
	const { contentId, season, episode } = parseVideoId(params.type, params.id);
	const [context, resume, segments] = await Promise.all([
		pullPlaybackMeta(
			params,
			async (type, id) => (await titleMeta(type, id))?.meta ?? null,
		),
		pullPlaybackResume(profileData(locals, fetch), params).catch(() => null),
		pullShellSettings(
			nuvio.withFetch(fetch),
			locals.services.get(CACHE),
			accountKey,
			profileId,
		)
			.then(({ ui }) =>
				pullMediaSegments({
					contentId,
					season: season ?? null,
					episode: episode ?? null,
					apiKey: ui.introDbApiKey,
				}),
			)
			.catch(() => null),
	]);
	return reply({
		type: context.metaType,
		contentId: context.contentId,
		videoId: context.videoId,
		season: context.season,
		episode: context.episode,
		title: context.heading,
		subtitle: context.subheading,
		poster: context.poster,
		background: context.background,
		logo: context.logo,
		runtime: context.info.runtime,
		next: context.next,
		resume,
		segments,
	});
};
