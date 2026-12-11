import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { formatCode } from "#lib/device-link/links.js";
import { DEVICE_LINKS } from "#lib/device-link/tokens.js";
import type { PageServerLoad } from "./$types";

/** What the QR code opens on the phone: the waiting sign-in its code names, if any. */
export const load: PageServerLoad = ({ locals, url }) => {
	const code = url.searchParams.get("code") ?? "";
	const pending = code ? locals.services.get(DEVICE_LINKS).find(code) : null;
	const done = url.searchParams.get("done");
	return {
		code,
		pending: pending
			? { code: formatCode(pending.code), device: pending.device }
			: null,
		done: done === "approved" || done === "denied" ? done : null,
		available: locals.services.get(BUILT_IN_BACKEND).ownsSession(locals),
		email: locals.session?.user.email ?? "",
	};
};
