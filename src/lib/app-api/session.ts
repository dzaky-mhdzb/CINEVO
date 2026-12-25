import { MAIN_PROFILE } from "#lib/nuvio/profile.js";
import { pullProfiles } from "#lib/nuvio/profiles-data.js";
import { accessOf } from "#lib/server/access.js";
import { CACHE, LOGGER } from "#lib/services/index.js";
import { pullShellSettings } from "#lib/settings/settings-data.js";
import { ensureSingleProfile } from "#lib/userdata/single-profile.js";

/** Who is signed in, whether they may watch, and their playback settings. */
export async function sessionView(
	locals: App.Locals,
	fetch: typeof globalThis.fetch,
) {
	const session = locals.session;
	if (!session) {
		return null;
	}
	const nuvio = locals.nuvio.withFetch(fetch);
	const cache = locals.services.get(CACHE);
	// The app never opens a page, whose layout gives a fresh account its
	// profile: this is where one that only ever used the app gets it.
	const listed = await pullProfiles(nuvio, cache, session.accountKey);
	const profiles = await ensureSingleProfile(locals, nuvio, listed).catch(
		(error: unknown) => {
			locals.services
				.get(LOGGER)
				.warn("Profile setup failed; will retry", { error: String(error) });
			return listed;
		},
	);
	const { ui } = await pullShellSettings(
		nuvio,
		cache,
		session.accountKey,
		MAIN_PROFILE,
	);
	const email = session.user.email ?? "";
	const profile = profiles.find((row) => row.profile_index === MAIN_PROFILE);
	const { access } = accessOf(locals, session.user.id);
	return {
		user: { email, name: profile?.name ?? email.split("@")[0] },
		access: {
			expiresAt: access?.expiresAt ?? null,
			expired: locals.accessExpired,
			free: access?.free ?? true,
		},
		settings: {
			preferredQuality: ui.preferredQuality,
			audioLanguage: ui.audioLanguage,
			subtitleLanguage: ui.subtitleLanguage,
			autoPlayNext: ui.autoPlayNext,
			upNextSeconds: ui.upNextSeconds,
		},
	};
}
