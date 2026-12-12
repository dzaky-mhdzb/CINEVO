import { error, json } from "@sveltejs/kit";
import { appSignsInWithGoogle } from "#lib/core/android-app.js";
import { safeRedirectPath } from "#lib/core/url.js";
import {
	APP_VERIFIER_COOKIE,
	APP_VERIFIER_SECONDS,
	challengeOf,
	newVerifier,
} from "#lib/device-link/app-handoffs.js";
import { m } from "#lib/i18n/index.js";
import { googleClient } from "#lib/server/sign-in.js";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

/**
 * "Continue with Google" in the Android app: keeps a fresh verifier in the
 * WebView's cookie, and answers with the page the app opens in the phone's
 * browser, which carries only the verifier's hash.
 */
export const POST: RequestHandler = async ({
	cookies,
	locals,
	request,
	url,
}) => {
	if (
		!(
			googleClient(locals, url.origin) &&
			appSignsInWithGoogle(request.headers.get("user-agent"))
		)
	) {
		error(404, m.error_not_found());
	}
	const body = (await request.json().catch(() => null)) as {
		redirectTo?: unknown;
	} | null;
	const redirectTo = safeRedirectPath(
		typeof body?.redirectTo === "string" ? body.redirectTo : null,
		resolve("/(protected)/(app)"),
	);
	const verifier = newVerifier();
	cookies.set(APP_VERIFIER_COOKIE, verifier, {
		path: resolve("auth/google"),
		httpOnly: true,
		sameSite: "lax",
		secure: url.protocol === "https:",
		maxAge: APP_VERIFIER_SECONDS,
	});
	const query = new URLSearchParams({ app: challengeOf(verifier) });
	if (redirectTo !== resolve("/(protected)/(app)")) {
		query.set("redirectTo", redirectTo);
	}
	return json(
		{ path: `${resolve("auth/google")}?${query}` },
		{ headers: { "cache-control": "no-store" } },
	);
};
