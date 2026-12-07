import { error, redirect } from "@sveltejs/kit";
import { m } from "#lib/i18n/index.js";
import { ADMIN } from "#lib/services/index.js";
import { NUVIO_ADMIN_PORT } from "$app/env/private";
import { resolve } from "$app/paths";
import type { PageServerLoad } from "./$types";

/** The admin dashboard's own sign-in; an admin already signed in goes straight on. */
export const load: PageServerLoad = ({ locals, url }) => {
	// With a port of its own, the dashboard's sign-in lives only there.
	if (NUVIO_ADMIN_PORT !== null && !locals.adminArea) {
		error(404, m.error_not_found());
	}
	const session = locals.session;
	if (
		session &&
		locals.services.get(ADMIN).isAdmin(session.user.email, session.trusted)
	) {
		redirect(303, resolve("admin"));
	}
	return {
		denied: url.searchParams.get("denied") === "1",
		// Without a port of its own the site's session is this one too.
		signedInElsewhere: session?.user.email ?? null,
	};
};
