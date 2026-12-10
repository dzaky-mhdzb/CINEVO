import { error } from "@sveltejs/kit";
import { LOCAL_DOWNLOADS } from "#lib/downloads/tokens.js";
import { m } from "#lib/i18n/index.js";
import { CACHE } from "#lib/services/index.js";
import { pullShellSettings } from "#lib/settings/settings-data.js";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = async ({ locals, parent, fetch }) => {
	const { profiles } = await parent();
	const profile =
		profiles?.find((entry) => entry.profile_index === locals.profileId) ?? null;

	if (!(locals.session && profile) || locals.profileId == null) {
		// The protected layout makes the main profile before this runs: still
		// none means the backend couldn't be reached.
		error(503, m.error_no_active_profile());
	}

	// Never rejects : a failed pull falls back to defaults (and isn't cached).
	const { ui, appAudio } = await pullShellSettings(
		locals.nuvio.withFetch(fetch),
		locals.services.get(CACHE),
		locals.session.accountKey,
		locals.profileId,
	);
	// Downloads go to a folder on this computer (the desktop app), not the browser.
	const downloadsOnDisk = locals.services.get(LOCAL_DOWNLOADS) !== null;
	return { profile, ui, appAudio, downloadsOnDisk };
};
