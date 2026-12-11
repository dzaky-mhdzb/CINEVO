import { json } from "@sveltejs/kit";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { DEVICE_LINK_COOKIE } from "#lib/device-link/qr.js";
import { DEVICE_LINKS } from "#lib/device-link/tokens.js";
import type { AuthSession } from "#lib/nuvio/index.js";
import { beginSession, builtInDefault } from "#lib/server/sign-in.js";
import { LOGGER } from "#lib/services/index.js";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

export type DeviceLinkStatus = "pending" | "expired" | "approved" | "refused";

function answer(state: DeviceLinkStatus) {
	return json({ state }, { headers: { "cache-control": "no-store" } });
}

/**
 * The QR page's poll. Once a phone approved its code, this very response
 * signs the device in: a new session on the built-in backend for the account
 * that approved, the session cookie set here like any sign-in.
 */
export const GET: RequestHandler = ({ cookies, locals }) => {
	const secret = cookies.get(DEVICE_LINK_COOKIE);
	const backend = builtInDefault(locals);
	if (!(secret && backend)) {
		return answer("expired");
	}
	const link = locals.services.get(DEVICE_LINKS).claim(secret);
	if (link.state !== "approved") {
		return answer(link.state);
	}
	cookies.delete(DEVICE_LINK_COOKIE, { path: resolve("auth/qr") });
	const outcome = locals.services
		.get(BUILT_IN_BACKEND)
		.deviceSignIn(link.grant.userId);
	if (!outcome.ok) {
		locals.services.get(LOGGER).warn("QR sign-in refused", {
			email: link.grant.email,
			reason: outcome.reason,
		});
		return answer("refused");
	}
	beginSession(
		locals,
		outcome.session as AuthSession,
		backend,
		link.grant.email,
	);
	return answer("approved");
};
