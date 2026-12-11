import { error } from "@sveltejs/kit";
import {
	deviceKindOf,
	formatCode,
	LINK_TTL_MS,
} from "#lib/device-link/links.js";
import { DEVICE_LINK_COOKIE, qrPath } from "#lib/device-link/qr.js";
import { DEVICE_LINKS } from "#lib/device-link/tokens.js";
import { m } from "#lib/i18n/index.js";
import { builtInDefault } from "#lib/server/sign-in.js";
import { RATE_LIMITER } from "#lib/services/index.js";
import { NUVIO_PUBLIC_URL } from "$app/env/private";
import { resolve } from "$app/paths";
import type { PageServerLoad } from "./$types";

const CODES_PER_ADDRESS = 30;
const CODE_WINDOW_MS = 15 * 60 * 1000;

/**
 * A fresh code for this device on every visit, its secret in a cookie only
 * `status` reads. Only where accounts live on this server: the phone's
 * approval mints the device a session of its own, which only this server's
 * own backend can do (any other backend would need the password).
 */
export const load: PageServerLoad = ({
	cookies,
	getClientAddress,
	locals,
	request,
	url,
}) => {
	if (builtInDefault(locals) === null) {
		error(404, m.auth_qr_unavailable());
	}
	if (
		!locals.services
			.get(RATE_LIMITER)
			.attempt(
				`device-link:${getClientAddress()}`,
				CODES_PER_ADDRESS,
				CODE_WINDOW_MS,
			)
	) {
		error(429, m.link_error_throttled());
	}
	const link = locals.services
		.get(DEVICE_LINKS)
		.start(deviceKindOf(request.headers.get("user-agent") ?? ""));
	if (!link) {
		error(503, m.link_error_throttled());
	}
	cookies.set(DEVICE_LINK_COOKIE, link.secret, {
		path: resolve("auth/qr"),
		httpOnly: true,
		sameSite: "lax",
		secure: url.protocol === "https:",
		maxAge: LINK_TTL_MS / 1000,
	});
	const linkUrl = new URL(resolve("link"), NUVIO_PUBLIC_URL ?? url.origin);
	return {
		code: formatCode(link.code),
		expiresAt: link.expiresAt,
		linkAddress: `${linkUrl.host}${linkUrl.pathname}`,
		qr: qrPath(`${linkUrl.href}?code=${link.code}`),
	};
};
