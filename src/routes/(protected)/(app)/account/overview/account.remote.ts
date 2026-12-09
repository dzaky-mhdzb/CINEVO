import { error, invalid, redirect } from "@sveltejs/kit";
import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { m } from "#lib/i18n/index.js";
import { NuvioApiError } from "#lib/nuvio/index.js";
import { LOGGER, RATE_LIMITER, SESSION } from "#lib/services/index.js";
import { SESSION_STORE } from "#lib/services/session-store.service.js";
import { USER_DATA_STORE } from "#lib/userdata/tokens.js";
import { resolve } from "$app/paths";
import { form, getRequestEvent } from "$app/server";

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const ATTEMPTS_PER_ACCOUNT = 5;

/** The signed-in built-in account, or a 404: the official API has neither form. */
function builtInAccount() {
	const { locals } = getRequestEvent();
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	if (!(locals.session && builtIn.ownsSession(locals))) {
		error(404, m.error_not_found());
	}
	return { locals, builtIn, session: locals.session };
}

/**
 * A new password for a built-in account that signs in with one, behind the
 * current one. Every other session of the account ends (see the backend's
 * `PUT user`); this one stays signed in.
 */
export const changePassword = form(
	v.object({
		_current: v.pipe(
			v.string(),
			v.nonEmpty(() => m.auth_error_password_required()),
			v.maxLength(1024),
		),
		_password: v.pipe(
			v.string(),
			v.minLength(8, () => m.auth_error_password_short()),
			v.maxLength(1024),
		),
	}),
	async (data, issue) => {
		const { locals, builtIn, session } = builtInAccount();
		const userId = session.user.id;
		if (builtIn.signInMethod(userId) !== "password") {
			error(404, m.error_not_found());
		}
		if (
			!locals.services
				.get(RATE_LIMITER)
				.attempt(
					`change-password:${userId}`,
					ATTEMPTS_PER_ACCOUNT,
					ATTEMPT_WINDOW_MS,
				)
		) {
			invalid(m.auth_error_rate_limited());
		}
		if (!(await builtIn.passwordMatches(userId, data._current))) {
			invalid(issue._current(m.account_delete_wrong_password()));
		}
		try {
			await locals.nuvio.updatePassword(data._password);
		} catch (cause) {
			if (!(cause instanceof NuvioApiError)) {
				throw cause;
			}
			if (cause.code === "same_password") {
				invalid(issue._password(m.account_password_same()));
			}
			invalid(m.error_default());
		}
		return { changed: true };
	},
);

/** Words why the backend kept the account; `wrong` for a confirmation that didn't match. */
function kept(cause: unknown, wrong: Parameters<typeof invalid>[0]): never {
	if (!(cause instanceof NuvioApiError)) {
		throw cause;
	}
	if (cause.status === 429) {
		invalid(m.auth_error_rate_limited());
	}
	if (cause.code === "invalid_credentials") {
		invalid(wrong);
	}
	invalid(m.error_default());
}

/**
 * The built-in backend's accounts only: the official API has no self-service
 * deletion. Confirmed with the password, or with the email for an account
 * that signs in with Google.
 */
export const deleteAccount = form(
	v.object({
		_password: v.optional(v.pipe(v.string(), v.maxLength(1024)), ""),
		_email: v.optional(v.pipe(v.string(), v.maxLength(254)), ""),
	}),
	async (data, issue) => {
		const { locals, builtIn, session } = builtInAccount();
		const services = locals.services;
		const google = builtIn.signInMethod(session.user.id) === "google";
		if (google && !data._email.trim()) {
			invalid(issue._email(m.account_delete_email_required()));
		}
		if (!(google || data._password)) {
			invalid(issue._password(m.auth_error_password_required()));
		}
		const { accountKey } = session;
		try {
			await locals.nuvio.deleteAccount(
				google ? "" : data._password,
				google ? data._email.trim() : "",
			);
		} catch (cause) {
			kept(
				cause,
				google
					? issue._email(m.account_delete_wrong_email())
					: issue._password(m.account_delete_wrong_password()),
			);
		}
		// This server's mirror of the account, and every browser signed in to it.
		services.get(USER_DATA_STORE).deleteUser(accountKey);
		services.get(SESSION_STORE).deleteAllForUser(accountKey);
		services.get(SESSION).clear();
		services.get(LOGGER).info("Built-in backend account deleted", {
			account: accountKey,
		});
		redirect(303, resolve("auth/sign-in"));
	},
);
