import { getRegistry, requireProfile, titleMeta } from "#lib/addons/server.js";
import { reply } from "#lib/app-api/respond.js";
import { CACHE } from "#lib/services/index.js";
import { homeCatalogs } from "#lib/settings/home-layout.js";
import { pullHomeLayout } from "#lib/settings/settings-data.js";
import { profileData } from "#lib/userdata/server.js";
import { pullContinueWatching } from "#lib/watch/watch-data.js";
import type { RequestHandler } from "./$types";

/**
 * Continue watching and the rows home shows. The rows come without titles:
 * the app asks `/catalog` for each, so a slow addon holds up its own row only.
 */
export const GET: RequestHandler = async ({ fetch, locals }) => {
	const { nuvio, profileId, accountKey } = requireProfile();
	const [layout, { registry }, resume] = await Promise.all([
		pullHomeLayout(nuvio, locals.services.get(CACHE), accountKey, profileId),
		getRegistry(),
		pullContinueWatching(
			profileData(locals, fetch),
			async (type, id) => (await titleMeta(type, id))?.meta ?? null,
		).catch(() => []),
	]);
	const rows = homeCatalogs(
		registry
			.catalogs()
			.filter(({ catalog }) => !catalog.extraRequired?.length)
			.map(({ addonId, addon, catalog }) => ({
				addonId,
				type: catalog.type,
				id: catalog.id,
				title: catalog.name ?? addon.manifest.name,
			})),
		layout,
	);
	return reply({ resume, rows });
};
