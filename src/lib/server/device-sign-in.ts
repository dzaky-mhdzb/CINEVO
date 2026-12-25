import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import type { DeviceLinkStatus } from "#lib/device-link/qr.js";
import { DEVICE_LINKS } from "#lib/device-link/tokens.js";
import type { AuthSession } from "#lib/nuvio/index.js";
import { LOGGER } from "#lib/services/index.js";
import { beginSession, builtInDefault } from "./sign-in.ts";

/**
 * A waiting device's poll. Once a phone approved its code, this very request
 * signs the device in: a new session on the built-in backend for the account
 * that approved, the session cookie set like any sign-in.
 */
export function claimDeviceLink(
	locals: App.Locals,
	secret: string | null | undefined,
): DeviceLinkStatus {
	const backend = builtInDefault(locals);
	if (!(secret && backend)) {
		return "expired";
	}
	const link = locals.services.get(DEVICE_LINKS).claim(secret);
	if (link.state !== "approved") {
		return link.state;
	}
	const outcome = locals.services
		.get(BUILT_IN_BACKEND)
		.deviceSignIn(link.grant.userId);
	if (!outcome.ok) {
		locals.services.get(LOGGER).warn("QR sign-in refused", {
			email: link.grant.email,
			reason: outcome.reason,
		});
		return "refused";
	}
	beginSession(
		locals,
		outcome.session as AuthSession,
		backend,
		link.grant.email,
	);
	return "approved";
}
