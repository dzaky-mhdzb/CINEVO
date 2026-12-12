import { error, redirect } from "@sveltejs/kit";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { safeRedirectPath } from "#lib/core/url.js";
import { APP_HANDOFFS, type AppHandoffGrant } from "#lib/device-link/tokens.js";
import { m } from "#lib/i18n/index.js";
import type { AuthSession } from "#lib/nuvio/index.js";
import {
	decodeFlow,
	exchangeCode,
	GOOGLE_FLOW_COOKIE,
	sameValue,
	verifiedIdentity,
} from "#lib/server/google-oauth.js";
import {
	beginSession,
	builtInDefault,
	googleClient,
} from "#lib/server/sign-in.js";
import { LOGGER, RATE_LIMITER } from "#lib/services/index.js";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const ATTEMPTS_PER_ADDRESS = 10;

/** Why the sign-in page says Google didn't sign the browser in (see `googleErrorMessage`). */
type GoogleError =
	| "cancelled"
	| "expired"
	| "failed"
	| "denied"
	| "suspended"
	| "admin"
	| "rate_limited";

function backToSignIn(reason: GoogleError): never {
	redirect(303, `${resolve("auth/sign-in")}?google_error=${reason}`);
}

/**
 * The Android app asked: the browser stays signed out, and hands the session
 * to the app, which only its own WebView can redeem (see `AppHandoffs`).
 */
function handToApp(
	locals: App.Locals,
	grant: AppHandoffGrant,
	challenge: string,
): never {
	const code = locals.services.get(APP_HANDOFFS).start(grant, challenge);
	if (!code) {
		backToSignIn("failed");
	}
	redirect(303, `${resolve("open-app")}?code=${encodeURIComponent(code)}`);
}

/** Google's way back: checks the round trip, then signs in (or signs up) the account it vouches for. */
export const GET: RequestHandler = async ({
	cookies,
	fetch,
	getClientAddress,
	locals,
	url,
}) => {
	const client = googleClient(locals, url.origin);
	const backend = builtInDefault(locals);
	if (!(client && backend)) {
		error(404, m.error_not_found());
	}
	const flow = decodeFlow(cookies.get(GOOGLE_FLOW_COOKIE));
	cookies.delete(GOOGLE_FLOW_COOKIE, { path: resolve("auth/google") });
	if (url.searchParams.get("error") === "access_denied") {
		backToSignIn("cancelled");
	}
	const state = url.searchParams.get("state") ?? "";
	const code = url.searchParams.get("code") ?? "";
	if (!(flow && code && sameValue(state, flow.state))) {
		backToSignIn("expired");
	}
	if (
		!locals.services
			.get(RATE_LIMITER)
			.attempt(
				`google-address:${getClientAddress()}`,
				ATTEMPTS_PER_ADDRESS,
				ATTEMPT_WINDOW_MS,
			)
	) {
		backToSignIn("rate_limited");
	}
	const logger = locals.services.get(LOGGER);
	let identity: { subject: string; email: string } | null = null;
	try {
		const idToken = await exchangeCode(client, code, flow.verifier, fetch);
		identity = idToken
			? verifiedIdentity(idToken, {
					clientId: client.clientId,
					nonce: flow.nonce,
					now: Date.now(),
				})
			: null;
	} catch (cause) {
		logger.warn("Google sign-in: token exchange failed", {
			error: cause instanceof Error ? cause.message : "Unknown error",
		});
	}
	if (!identity) {
		backToSignIn("failed");
	}
	const outcome = locals.services
		.get(BUILT_IN_BACKEND)
		.externalSignIn({ provider: "google", ...identity });
	if (!outcome.ok) {
		logger.warn("Google sign-in refused", {
			email: identity.email,
			reason: outcome.reason,
		});
		backToSignIn(outcome.reason);
	}
	const redirectTo = safeRedirectPath(
		flow.redirectTo,
		resolve("/(protected)/(app)"),
	);
	if (flow.app) {
		handToApp(
			locals,
			{
				session: outcome.session as AuthSession,
				email: identity.email,
				redirectTo,
			},
			flow.app,
		);
	}
	beginSession(locals, outcome.session as AuthSession, backend, identity.email);
	redirect(303, redirectTo);
};
