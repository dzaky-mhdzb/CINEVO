import { refuse, reply } from "#lib/app-api/respond.js";
import { deviceKindOf, formatCode } from "#lib/device-link/links.js";
import { qrPath } from "#lib/device-link/qr.js";
import { DEVICE_LINKS } from "#lib/device-link/tokens.js";
import { builtInDefault } from "#lib/server/sign-in.js";
import { RATE_LIMITER } from "#lib/services/index.js";
import { NUVIO_PUBLIC_URL } from "$app/env/private";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

const CODES_PER_ADDRESS = 30;
const WINDOW_MS = 15 * 60 * 1000;

/** A code for a phone to approve. The secret claims it: the app alone keeps it. */
export const POST: RequestHandler = ({
	getClientAddress,
	locals,
	request,
	url,
}) => {
	if (builtInDefault(locals) === null) {
		return refuse(404, "unavailable");
	}
	const allowed = locals.services
		.get(RATE_LIMITER)
		.attempt(`device-link:${getClientAddress()}`, CODES_PER_ADDRESS, WINDOW_MS);
	const link = allowed
		? locals.services
				.get(DEVICE_LINKS)
				.start(deviceKindOf(request.headers.get("user-agent") ?? ""))
		: null;
	if (!link) {
		return refuse(429, "throttled");
	}
	const page = new URL(resolve("link"), NUVIO_PUBLIC_URL ?? url.origin);
	return reply({
		secret: link.secret,
		code: formatCode(link.code),
		address: `${page.host}${page.pathname}`,
		expiresAt: link.expiresAt,
		qr: qrPath(`${page.href}?code=${link.code}`),
	});
};
