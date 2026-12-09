import { m } from "#lib/i18n/index.js";

/** The sign-in page's words for the `google_error` its Google callback sent back with. */
export function googleErrorMessage(code: string | null): string | null {
	switch (code) {
		case null:
			return null;
		case "cancelled":
			return m.auth_google_error_cancelled();
		case "expired":
			return m.auth_google_error_expired();
		case "denied":
			return m.auth_error_invite_only();
		case "suspended":
			return m.auth_error_suspended();
		case "admin":
			return m.auth_google_error_admin();
		case "rate_limited":
			return m.auth_error_rate_limited();
		default:
			return m.auth_google_error_failed();
	}
}
