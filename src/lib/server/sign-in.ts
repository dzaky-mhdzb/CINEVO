import { recordSignIn } from "#lib/admin/admin-data.js";
import { policyOrDefault } from "#lib/admin/backends-data.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import {
	accountKey,
	backendOrigin,
	type NuvioBackend,
} from "#lib/nuvio/backend.js";
import type { AuthSession } from "#lib/nuvio/index.js";
import { DATABASE, LOGGER, SESSION } from "#lib/services/index.js";
import { NUVIO_SYNC } from "#lib/userdata/tokens.js";
import {
	NUVIO_GOOGLE_CLIENT_ID,
	NUVIO_GOOGLE_CLIENT_SECRET,
	NUVIO_PUBLIC_URL,
} from "$app/env/private";
import { resolve } from "$app/paths";
import type { GoogleClient } from "./google-oauth.ts";

type Locals = Pick<App.Locals, "services">;

/**
 * Metrics are a side-effect of signing in, never a condition of it: a failed
 * write is logged and swallowed rather than turning a valid sign-in into a 500.
 */
function record(locals: Locals, email: string, userId: string): void {
	const db = locals.services.get(DATABASE).tryConnect();
	if (!db) {
		return;
	}
	try {
		recordSignIn(db, email, userId);
	} catch (error) {
		locals.services.get(LOGGER).error("Could not record a sign-in", {
			error: error instanceof Error ? error : "Unknown error",
		});
	}
}

/** Stores a session the backend handed out, and counts the sign-in. Returns its account key. */
export function beginSession(
	locals: Locals,
	session: AuthSession,
	backend: NuvioBackend | null,
	email: string,
): string {
	locals.services.get(SESSION).write(session, backend);
	const key = accountKey(session.user.id, backend);
	const shown = session.user.email ?? email;
	record(
		locals,
		backend ? `${shown} (${backendOrigin(backend.url)})` : shown,
		key,
	);
	// Pull what the Nuvio apps changed while this browser was away.
	locals.services.get(NUVIO_SYNC).touch(key);
	return key;
}

/** The instance default when it is this server's own backend. */
export function builtInDefault(locals: Locals): NuvioBackend | null {
	const fallback = policyOrDefault(
		locals.services.get(DATABASE).tryConnect(),
	).defaultBackend;
	return fallback && locals.services.get(BUILT_IN_BACKEND).owns(fallback)
		? fallback
		: null;
}

/**
 * The Google client when both halves are set and accounts live on this
 * server: Google can only vouch for an address to a backend that trusts it.
 */
export function googleClient(
	locals: Locals,
	origin: string,
): GoogleClient | null {
	if (
		!(NUVIO_GOOGLE_CLIENT_ID && NUVIO_GOOGLE_CLIENT_SECRET) ||
		builtInDefault(locals) === null
	) {
		return null;
	}
	return {
		clientId: NUVIO_GOOGLE_CLIENT_ID,
		clientSecret: NUVIO_GOOGLE_CLIENT_SECRET,
		redirectUri: `${NUVIO_PUBLIC_URL ?? origin}${resolve("auth/google/callback")}`,
	};
}
