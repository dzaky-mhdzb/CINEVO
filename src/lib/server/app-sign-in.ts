import { canSignIn } from "#lib/admin/admin-data.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { clientOptions } from "#lib/nuvio/backend.js";
import { NuvioApiError, NuvioClient } from "#lib/nuvio/index.js";
import { ADMIN, DATABASE, LOGGER, RATE_LIMITER } from "#lib/services/index.js";
import { beginSession, builtInDefault } from "./sign-in.ts";

const WINDOW_MS = 15 * 60 * 1000;
const PER_ADDRESS = 10;
const PER_EMAIL = 5;

export type AppSignInRefusal =
	| "throttled"
	| "unavailable"
	| "invite_only"
	| "credentials"
	| "email_not_confirmed"
	| "suspended"
	| "use_google"
	| "failed";

const REFUSALS: Record<string, AppSignInRefusal> = {
	email_not_confirmed: "email_not_confirmed",
	user_banned: "suspended",
	google_account: "use_google",
};

function refusalOf(error: NuvioApiError): AppSignInRefusal {
	const known = error.code ? REFUSALS[error.code] : undefined;
	if (known) {
		return known;
	}
	return [400, 401, 403].includes(error.status) ? "credentials" : "failed";
}

/**
 * The Android app's email and password sign-in, on this server's own backend.
 * It shares the sign-in form's attempt limits (same keys), so the app is no
 * second set of guesses, and its lock: checked before the password is, with
 * the same answer either way. Null once signed in.
 */
export async function appSignIn(
	event: {
		locals: App.Locals;
		fetch: typeof globalThis.fetch;
		getClientAddress: () => string;
	},
	credentials: { email: string; password: string },
): Promise<AppSignInRefusal | null> {
	const { locals } = event;
	const { email, password } = credentials;
	const limiter = locals.services.get(RATE_LIMITER);
	if (
		!(
			limiter.attempt(
				`address:${event.getClientAddress()}`,
				PER_ADDRESS,
				WINDOW_MS,
			) && limiter.attempt(`email:${email.toLowerCase()}`, PER_EMAIL, WINDOW_MS)
		)
	) {
		return "throttled";
	}
	const backend = builtInDefault(locals);
	const db = locals.services.get(DATABASE).tryConnect();
	if (!(backend && db)) {
		return "unavailable";
	}
	if (!canSignIn(db, email, locals.services.get(ADMIN).isAdmin(email, true))) {
		return "invite_only";
	}
	try {
		const session = await new NuvioClient(
			clientOptions(
				backend,
				event.fetch,
				locals.services.get(BUILT_IN_BACKEND),
			),
		).signInWithPassword({ email, password });
		beginSession(locals, session, backend, email);
		return null;
	} catch (error) {
		if (!(error instanceof NuvioApiError)) {
			throw error;
		}
		locals.services
			.get(LOGGER)
			.warn("App sign-in failed", { email, status: error.status });
		return refusalOf(error);
	}
}
