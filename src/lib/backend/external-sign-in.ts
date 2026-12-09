import type { Database } from "bun:sqlite";
import { canSignIn, normalizeEmail } from "#lib/admin/admin-data.js";
import type { AdminService } from "#lib/services/admin.service.js";
import {
	type BackendAccounts,
	DAY_MS,
	type IdentityProvider,
	NO_PASSWORD,
} from "./accounts.ts";
import type { BackendAuth } from "./auth.ts";

/** Who an outside provider says signed in: its own id for them, and an address it verified. */
export interface ExternalIdentity {
	provider: IdentityProvider;
	subject: string;
	email: string;
}

/** A session in GoTrue's shape, or why the provider's sign-in is turned away. */
export type ExternalSignIn =
	| { ok: true; session: ReturnType<BackendAuth["session"]> }
	| { ok: false; reason: "admin" | "denied" | "suspended" };

interface Deps {
	accounts: BackendAccounts;
	auth: Pick<BackendAuth, "session">;
	admin: Pick<AdminService, "isAdmin">;
	db: () => Database;
	now: () => number;
}

/**
 * Signs in the account the provider's subject is linked to, else the one with
 * its verified address (linking it), else a new one with no password and the
 * same trial as a sign-up. An admin's address is refused: admins sign in with
 * their password on the admin page. The instance lock applies as to anyone.
 */
export function externalSignIn(
	deps: Deps,
	identity: ExternalIdentity,
): ExternalSignIn {
	const { accounts } = deps;
	const email = normalizeEmail(identity.email);
	const linked = accounts.userByIdentity(identity.provider, identity.subject);
	const existing = linked ?? accounts.userByEmail(email);
	const address = existing?.email ?? email;
	if (deps.admin.isAdmin(address, true)) {
		return { ok: false, reason: "admin" };
	}
	if (!canSignIn(deps.db(), address, false)) {
		return { ok: false, reason: "denied" };
	}
	const user =
		existing ??
		accounts.createUser(
			email,
			NO_PASSWORD,
			true,
			deps.now() + accounts.trialDays() * DAY_MS,
		) ??
		// Made by a sign-up a moment ago.
		accounts.userByEmail(email);
	if (!user) {
		return { ok: false, reason: "denied" };
	}
	if (!linked) {
		accounts.linkIdentity(identity.provider, identity.subject, user.id);
	}
	if (user.suspended_at !== null) {
		return { ok: false, reason: "suspended" };
	}
	return {
		ok: true,
		session: deps.auth.session(user, accounts.createSession(user.id)),
	};
}
