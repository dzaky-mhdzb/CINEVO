import { redirect } from "@sveltejs/kit";
import { BUILT_IN_MOUNT } from "#lib/backend/handler.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { imageUrlOrNull } from "#lib/core/url.js";
import { safeColor, toProfileView } from "#lib/nuvio/profile.js";
import { pullAvatars, pullProfiles } from "#lib/nuvio/profiles-data.js";
import { adminUrl } from "#lib/server/admin-port.js";
import { ADMIN, CACHE, SESSION } from "#lib/services/index.js";
import { PAYMENTS } from "#lib/services/payments.service.js";
import { NUVIO_ADMIN_PORT, NUVIO_ADMIN_PUBLIC_URL } from "$app/env/private";
import { resolve } from "$app/paths";
import type { LayoutServerLoad } from "./$types";

/**
 * The admin port signs in on its own page, into a session of its own. A
 * session there that isn't an admin's (one demoted since it signed in) is
 * signed out and sent back with a word on why, rather than a bare 404. Here,
 * before anything is fetched with its token: the page's load runs alongside.
 */
async function adminPortGate(locals: App.Locals): Promise<void> {
	if (!locals.adminArea || NUVIO_ADMIN_PORT === null) {
		return;
	}
	const session = locals.session;
	if (!session) {
		redirect(303, resolve("admin/login"));
	}
	if (locals.services.get(ADMIN).isAdmin(session.user.email, session.trusted)) {
		return;
	}
	await locals.nuvio.signOut().catch(() => undefined);
	locals.services.get(SESSION).clear();
	redirect(303, `${resolve("admin/login")}?denied=1`);
}

export const load: LayoutServerLoad = async ({ locals, url, fetch }) => {
	await adminPortGate(locals);
	if (!locals.session) {
		const redirectTo = encodeURIComponent(url.pathname + url.search);
		redirect(303, `${resolve("auth/sign-in")}?redirectTo=${redirectTo}`);
	}

	const nuvio = locals.nuvio.withFetch(fetch);
	const cache = locals.services.get(CACHE);

	// The profile list is load-bearing (you can't pick a profile without it) so
	// this one is allowed to fail loudly : but it's still 12s-bounded, never a
	// hang. Avatars are cosmetic: fall back to initials. Both are cached, so a
	// warm page load waits on neither.
	const [profileList, avatarList] = await Promise.allSettled([
		pullProfiles(nuvio, cache, locals.session.accountKey),
		pullAvatars(nuvio, cache),
	]);
	if (profileList.status === "rejected") {
		throw profileList.reason;
	}
	const profiles = profileList.value;
	const avatars = avatarList.status === "fulfilled" ? avatarList.value : [];

	const catalog = new Map(avatars.map((entry) => [entry.id, entry]));

	// An account on the built-in backend has an access period (null: none
	// ends); any other backend's accounts have no such thing to show.
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	const onBuiltIn = builtIn.ownsSession(locals);
	const managed = onBuiltIn ? builtIn.user(locals.session.user.id) : null;
	// The built-in backend's stored URL keeps the address it was first set up
	// on (a dev server's, say), and a request's own origin can't be trusted
	// to have the right scheme behind the adapter: its avatars get a path on
	// this site, which the browser resolves against the page it is on.
	const avatarBase = onBuiltIn ? BUILT_IN_MOUNT : undefined;
	const avatarUrl = (path: string) => nuvio.avatarUrl(path, avatarBase);

	return {
		user: locals.session.user,
		accountKey: locals.session.accountKey,
		// Drives the nav entry only : every admin route and remote function
		// checks server-side on its own.
		isAdmin: locals.services
			.get(ADMIN)
			.isAdmin(locals.session.user.email, locals.session.trusted),
		// The dashboard: on its own port when there is one.
		adminHref:
			NUVIO_ADMIN_PORT === null
				? resolve("admin")
				: adminUrl(url, NUVIO_ADMIN_PORT, NUVIO_ADMIN_PUBLIC_URL),
		access: managed
			? {
					expiresAt: managed.isAdmin ? null : managed.expiresAt,
					expired: managed.status === "expired",
					// Signed up with no trial and no voucher yet: access that ended
					// as it started.
					neverActive:
						!managed.isAdmin &&
						managed.expiresAt !== null &&
						managed.expiresAt <= managed.createdAt,
				}
			: null,
		// Packages to buy more watch time, when the gateway is set up and the
		// account has an end to extend.
		packages:
			managed &&
			!managed.isAdmin &&
			managed.expiresAt !== null &&
			locals.services.get(PAYMENTS).enabled()
				? locals.services.get(PAYMENTS).packages()
				: [],
		profileId: locals.profileId,
		profiles: profiles
			.sort((a, b) => a.profile_index - b.profile_index)
			.map((profile) => toProfileView(profile, catalog, avatarUrl)),
		avatarCatalog: avatars
			.filter((entry) => entry.is_active)
			.sort((a, b) => a.sort_order - b.sort_order)
			.map((entry) => ({
				id: entry.id,
				name: entry.display_name,
				url: imageUrlOrNull(avatarUrl(entry.storage_path)),
				bgColor: safeColor(entry.bg_color),
			})),
	};
};
