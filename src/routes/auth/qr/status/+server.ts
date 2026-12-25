import { json } from "@sveltejs/kit";
import { DEVICE_LINK_COOKIE } from "#lib/device-link/qr.js";
import { claimDeviceLink } from "#lib/server/device-sign-in.js";
import { resolve } from "$app/paths";
import type { RequestHandler } from "./$types";

/** The QR page's poll: signs the device in once a phone approved its code. */
export const GET: RequestHandler = ({ cookies, locals }) => {
	const state = claimDeviceLink(locals, cookies.get(DEVICE_LINK_COOKIE));
	if (state === "approved" || state === "refused") {
		cookies.delete(DEVICE_LINK_COOKIE, { path: resolve("auth/qr") });
	}
	return json({ state }, { headers: { "cache-control": "no-store" } });
};
