import { authError } from "./http.ts";

/** GoTrue's error answers that the auth endpoints share. */

export function rateLimited(): Response {
	return authError(
		429,
		"over_request_rate_limit",
		"Request rate limit reached",
	);
}

export function invalidEmail(): Response {
	return authError(
		400,
		"validation_failed",
		"Unable to validate email address: invalid format",
	);
}

/** GoTrue's code for a banned user: an admin suspended the account. */
export function refused(): Response {
	return authError(403, "user_banned", "User is banned");
}

export function mailUnavailable(): Response {
	return authError(
		422,
		"email_provider_disabled",
		"Email sending is not set up on this instance",
	);
}

export function userNotFound(): Response {
	return authError(
		403,
		"user_not_found",
		"User from sub claim in JWT does not exist",
	);
}

/** An account linked to Google signs in through Google only: no password, no reset. */
export function googleOnly(): Response {
	return authError(400, "google_account", "This account signs in with Google");
}
