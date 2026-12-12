import { error, redirect } from "@sveltejs/kit";
import { safeRedirectPath } from "#lib/core/url.js";
import { isChallenge } from "#lib/device-link/app-handoffs.js";
import { m } from "#lib/i18n/index.js";
import {
	authorizeUrl,
	encodeFlow,
	GOOGLE_FLOW_COOKIE,
	GOOGLE_FLOW_SECONDS,
	newGoogleFlow,
} from "#lib/server/google-oauth.js";
import { googleClient } from "#lib/server/sign-in.js";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

/**
 * Sends the browser to Google's account picker, remembering how to check its
 * way back. `?app=<challenge>`: the Android app opened this in the phone's
 * browser, and the sign-in goes back to the app (see `AppHandoffs`).
 */
export const GET: RequestHandler = ({ cookies, locals, url }) => {
	const client = googleClient(locals, url.origin);
	if (!client) {
		error(404, m.error_not_found());
	}
	const app = url.searchParams.get("app");
	const flow = newGoogleFlow(
		safeRedirectPath(
			url.searchParams.get("redirectTo"),
			resolve("/(protected)/(app)"),
		),
		isChallenge(app) ? app : undefined,
	);
	cookies.set(GOOGLE_FLOW_COOKIE, encodeFlow(flow), {
		path: resolve("auth/google"),
		httpOnly: true,
		// Lax: Google sends the browser back with a top-level GET.
		sameSite: "lax",
		secure: url.protocol === "https:",
		maxAge: GOOGLE_FLOW_SECONDS,
	});
	redirect(303, authorizeUrl(client, flow), {
		external: ["https://accounts.google.com"],
	});
};
