import { redirect } from "@sveltejs/kit";
import { APP_VERIFIER_COOKIE } from "#lib/device-link/app-handoffs.js";
import { APP_HANDOFFS } from "#lib/device-link/tokens.js";
import { beginSession, builtInDefault } from "#lib/server/sign-in.js";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

/**
 * Where the Android app's WebView lands when the phone's browser hands a
 * Google sign-in back (`cinevo://google?code=…`): the code, with the verifier
 * this WebView kept, signs it in.
 */
export const GET: RequestHandler = ({ cookies, locals, url }) => {
	const verifier = cookies.get(APP_VERIFIER_COOKIE);
	cookies.delete(APP_VERIFIER_COOKIE, { path: resolve("auth/google") });
	const code = url.searchParams.get("code") ?? "";
	const backend = builtInDefault(locals);
	const grant =
		verifier && code && backend
			? locals.services.get(APP_HANDOFFS).redeem(code, verifier)
			: null;
	if (!(grant && backend)) {
		redirect(303, `${resolve("auth/sign-in")}?google_error=expired`);
	}
	beginSession(locals, grant.session, backend, grant.email);
	redirect(303, grant.redirectTo);
};
