import { reply } from "#lib/app-api/respond.js";
import {
	pullLibraryItems,
	pullLibraryProgress,
} from "#lib/library/library-data.js";
import { requireProfile } from "#lib/server/guards.js";
import { profileData } from "#lib/userdata/server.js";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ fetch, locals }) => {
	requireProfile();
	const data = profileData(locals, fetch);
	const [items, progress] = await Promise.all([
		pullLibraryItems(data),
		pullLibraryProgress(data),
	]);
	return reply({ items, progress });
};
