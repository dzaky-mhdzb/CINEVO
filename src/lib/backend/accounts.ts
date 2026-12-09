import type { Database } from "bun:sqlite";
import {
	createHash,
	createHmac,
	hkdfSync,
	randomBytes,
	randomUUID,
} from "node:crypto";
import type { DatabaseService } from "#lib/services/database.service.js";

// Times are unix ms. Refresh and email tokens are stored as their SHA-256 only.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS backend_users (
	id                  TEXT PRIMARY KEY,
	email               TEXT NOT NULL UNIQUE,
	password_hash       TEXT NOT NULL,
	created_at          INTEGER NOT NULL,
	updated_at          INTEGER NOT NULL,
	last_sign_in_at     INTEGER,
	email_confirmed_at  INTEGER
);
CREATE TABLE IF NOT EXISTS backend_sessions (
	id          TEXT PRIMARY KEY,
	user_id     TEXT NOT NULL REFERENCES backend_users (id) ON DELETE CASCADE,
	created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS backend_sessions_user ON backend_sessions (user_id);
CREATE TABLE IF NOT EXISTS backend_refresh_tokens (
	token_hash  TEXT PRIMARY KEY,
	session_id  TEXT NOT NULL REFERENCES backend_sessions (id) ON DELETE CASCADE,
	revoked     INTEGER NOT NULL DEFAULT 0,
	expires_at  INTEGER NOT NULL,
	revoked_at  INTEGER
);
CREATE INDEX IF NOT EXISTS backend_refresh_tokens_session ON backend_refresh_tokens (session_id);
CREATE INDEX IF NOT EXISTS backend_refresh_tokens_expires ON backend_refresh_tokens (expires_at);
CREATE TABLE IF NOT EXISTS backend_email_tokens (
	token_hash  TEXT PRIMARY KEY,
	user_id     TEXT NOT NULL REFERENCES backend_users (id) ON DELETE CASCADE,
	kind        TEXT NOT NULL,
	expires_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS backend_email_tokens_user ON backend_email_tokens (user_id, kind);
CREATE TABLE IF NOT EXISTS backend_identities (
	provider    TEXT NOT NULL,
	subject     TEXT NOT NULL,
	user_id     TEXT NOT NULL REFERENCES backend_users (id) ON DELETE CASCADE,
	created_at  INTEGER NOT NULL,
	PRIMARY KEY (provider, subject)
);
CREATE INDEX IF NOT EXISTS backend_identities_user ON backend_identities (user_id);
`;

/** Columns added after the first release: users that existed then were never asked to confirm. */
const ADDED_COLUMNS = [
	{
		table: "backend_users",
		column: "email_confirmed_at",
		backfill: "UPDATE backend_users SET email_confirmed_at = created_at",
	},
	{ table: "backend_refresh_tokens", column: "revoked_at", backfill: null },
	// Set by an admin; null means not suspended / no end to the access period.
	{ table: "backend_users", column: "suspended_at", backfill: null },
	{ table: "backend_users", column: "expires_at", backfill: null },
];

const KEY_SETTING = "builtin_backend.publishable_key";
const TRIAL_SETTING = "builtin_backend.trial_days";
const PAYMENT_SETTING = "builtin_backend.payment_required";
/**
 * What a self sign-up gets until an admin says otherwise: nothing. A new
 * account waits for a voucher, so making accounts earns no free time.
 */
export const DEFAULT_TRIAL_DAYS = 0;
export const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_TOKEN_MS = 30 * 24 * 60 * 60 * 1000;
// GoTrue's default: a client that lost the answer to its refresh may retry it.
const REFRESH_REUSE_INTERVAL_MS = 10 * 1000;
const EMAIL_TOKEN_MS: Record<EmailTokenKind, number> = {
	recovery: 60 * 60 * 1000,
	signup: 24 * 60 * 60 * 1000,
};

export type EmailTokenKind = "recovery" | "signup";

/** An outside sign-in provider an account can be linked to. */
export type IdentityProvider = "google";

/** What an account made through a provider holds instead of a password hash: no password matches it. */
export const NO_PASSWORD = "";

export interface BackendUser {
	id: string;
	email: string;
	password_hash: string;
	created_at: number;
	updated_at: number;
	last_sign_in_at: number | null;
	email_confirmed_at: number | null;
	suspended_at: number | null;
	/** End of the access period; null for none. */
	expires_at: number | null;
}

/** Whether the user may use the instance right now. */
export type AccessStatus = "active" | "suspended" | "expired";

export function accessOf(
	user: Pick<BackendUser, "suspended_at" | "expires_at">,
	now: number,
): AccessStatus {
	if (user.suspended_at !== null) {
		return "suspended";
	}
	return user.expires_at !== null && user.expires_at <= now
		? "expired"
		: "active";
}

export interface IssuedSession {
	userId: string;
	sessionId: string;
	refreshToken: string;
}

export type RefreshOutcome =
	| ({ status: "ok" } & IssuedSession)
	| { status: "missing" | "reused" | "expired" };

function sha256(value: string): string {
	return createHash("sha256").update(value).digest("hex");
}

/** The built-in backend's users and their sessions (one refresh-token family each). */
export class BackendAccounts {
	#migrated: Database | null = null;
	readonly #refreshKey: Buffer;

	constructor(
		private readonly database: Pick<DatabaseService, "connect">,
		secret: string,
		private readonly now: () => number = Date.now,
	) {
		this.#refreshKey = Buffer.from(
			hkdfSync(
				"sha256",
				secret,
				"",
				"nuvio-web built-in backend refresh v1",
				32,
			),
		);
	}

	#db(): Database {
		const db = this.database.connect();
		if (this.#migrated !== db) {
			db.run(SCHEMA);
			for (const { table, column, backfill } of ADDED_COLUMNS) {
				const columns = db
					.query<{ name: string }, [string]>(
						"SELECT name FROM pragma_table_info(?)",
					)
					.all(table);
				if (!columns.some((existing) => existing.name === column)) {
					db.run(`ALTER TABLE ${table} ADD COLUMN ${column} INTEGER`);
					if (backfill) {
						db.run(backfill);
					}
				}
			}
			this.#migrated = db;
		}
		return db;
	}

	publishableKey(): string {
		const db = this.#db();
		db.query("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").run(
			KEY_SETTING,
			`sb_publishable_${randomBytes(24).toString("base64url")}`,
		);
		return (
			db
				.query<{ value: string }, [string]>(
					"SELECT value FROM settings WHERE key = ?",
				)
				.get(KEY_SETTING)?.value ?? ""
		);
	}

	userByEmail(email: string): BackendUser | null {
		return this.#db()
			.query<BackendUser, [string]>(
				"SELECT * FROM backend_users WHERE email = ?",
			)
			.get(email);
	}

	userById(id: string): BackendUser | null {
		return this.#db()
			.query<BackendUser, [string]>("SELECT * FROM backend_users WHERE id = ?")
			.get(id);
	}

	countUsers(): number {
		return (
			this.#db()
				.query<{ total: number }, []>(
					"SELECT COUNT(*) AS total FROM backend_users",
				)
				.get()?.total ?? 0
		);
	}

	/** Every user, newest first. */
	listUsers(): BackendUser[] {
		return this.#db()
			.query<BackendUser, []>(
				"SELECT * FROM backend_users ORDER BY created_at DESC",
			)
			.all();
	}

	/** Null when the email is taken. */
	createUser(
		email: string,
		passwordHash: string,
		confirmed = true,
		expiresAt: number | null = null,
	): BackendUser | null {
		const id = randomUUID();
		const now = this.now();
		const inserted = this.#db()
			.query(
				`INSERT INTO backend_users (id, email, password_hash, created_at, updated_at, email_confirmed_at, expires_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(email) DO NOTHING`,
			)
			.run(
				id,
				email,
				passwordHash,
				now,
				now,
				confirmed ? now : null,
				expiresAt,
			);
		return inserted.changes === 1 ? this.userById(id) : null;
	}

	/** Days of access a self sign-up starts with; 0 for none (it needs a voucher). */
	trialDays(): number {
		const value = this.#db()
			.query<{ value: string }, [string]>(
				"SELECT value FROM settings WHERE key = ?",
			)
			.get(TRIAL_SETTING)?.value;
		const days = value === undefined ? DEFAULT_TRIAL_DAYS : Number(value);
		return Number.isInteger(days) && days >= 0 ? days : DEFAULT_TRIAL_DAYS;
	}

	setTrialDays(days: number): void {
		this.#db()
			.query(
				"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
			)
			.run(TRIAL_SETTING, String(days));
	}

	/**
	 * Whether a run-out access period locks an account out. Off, the service
	 * is free: every period keeps running as before, it just isn't enforced,
	 * so turning it back on brings the paid system back as it was. On until
	 * an admin says otherwise.
	 */
	paymentRequired(): boolean {
		return (
			this.#db()
				.query<{ value: string }, [string]>(
					"SELECT value FROM settings WHERE key = ?",
				)
				.get(PAYMENT_SETTING)?.value !== "0"
		);
	}

	setPaymentRequired(required: boolean): void {
		this.#db()
			.query(
				"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
			)
			.run(PAYMENT_SETTING, required ? "1" : "0");
	}

	/** False when another user already has that email. */
	setEmail(userId: string, email: string): boolean {
		const taken = this.userByEmail(email);
		if (taken && taken.id !== userId) {
			return false;
		}
		this.#db()
			.query("UPDATE backend_users SET email = ?, updated_at = ? WHERE id = ?")
			.run(email, this.now(), userId);
		return true;
	}

	/** Suspending signs the user out everywhere. */
	setSuspended(userId: string, suspended: boolean): void {
		const db = this.#db();
		db.transaction(() => {
			db.query(
				"UPDATE backend_users SET suspended_at = ?, updated_at = ? WHERE id = ?",
			).run(suspended ? this.now() : null, this.now(), userId);
			if (suspended) {
				this.revokeUserSessions(userId, null);
			}
		})();
	}

	/** A user past the end stays signed in: the app gates what they can watch. */
	setExpiry(userId: string, expiresAt: number | null): void {
		this.#db()
			.query(
				"UPDATE backend_users SET expires_at = ?, updated_at = ? WHERE id = ?",
			)
			.run(expiresAt, this.now(), userId);
	}

	/** Moves each account's end date `ms` later, in one transaction. */
	extendExpiry(userIds: readonly string[], ms: number): void {
		const db = this.#db();
		const update = db.query(
			"UPDATE backend_users SET expires_at = expires_at + ?, updated_at = ? WHERE id = ? AND expires_at IS NOT NULL",
		);
		db.transaction(() => {
			for (const id of userIds) {
				update.run(ms, this.now(), id);
			}
		})();
	}

	/** The account a provider's subject is linked to, whatever its email is now. */
	userByIdentity(
		provider: IdentityProvider,
		subject: string,
	): BackendUser | null {
		return this.#db()
			.query<BackendUser, [string, string]>(
				`SELECT u.* FROM backend_identities i JOIN backend_users u ON u.id = i.user_id
				 WHERE i.provider = ? AND i.subject = ?`,
			)
			.get(provider, subject);
	}

	/** Whether the account is linked to a provider: it then signs in through that provider only. */
	hasIdentity(userId: string): boolean {
		return (
			this.#db()
				.query<{ found: number }, [string]>(
					"SELECT 1 AS found FROM backend_identities WHERE user_id = ? LIMIT 1",
				)
				.get(userId) !== null
		);
	}

	/**
	 * Links the subject to the account; the provider vouched for the address,
	 * so it counts as confirmed too.
	 */
	linkIdentity(
		provider: IdentityProvider,
		subject: string,
		userId: string,
	): void {
		const db = this.#db();
		db.transaction(() => {
			db.query(
				"INSERT INTO backend_identities (provider, subject, user_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
			).run(provider, subject, userId, this.now());
			db.query(
				"UPDATE backend_users SET email_confirmed_at = COALESCE(email_confirmed_at, ?) WHERE id = ?",
			).run(this.now(), userId);
		})();
	}

	/** Every session and token goes with the user (ON DELETE CASCADE). */
	deleteUser(userId: string): void {
		this.#db().query("DELETE FROM backend_users WHERE id = ?").run(userId);
	}

	/** Ends every other session and any reset link still out. */
	setPassword(
		userId: string,
		passwordHash: string,
		keepSessionId: string,
	): void {
		const db = this.#db();
		db.transaction(() => {
			db.query(
				"UPDATE backend_users SET password_hash = ?, updated_at = ? WHERE id = ?",
			).run(passwordHash, this.now(), userId);
			db.query("DELETE FROM backend_email_tokens WHERE user_id = ?").run(
				userId,
			);
			this.revokeUserSessions(userId, keepSessionId);
		})();
	}

	/** A fresh single-use link token; the user's earlier one of that kind stops working. */
	issueEmailToken(userId: string, kind: EmailTokenKind): string {
		const token = randomBytes(32).toString("base64url");
		const db = this.#db();
		db.transaction(() => {
			db.query(
				"DELETE FROM backend_email_tokens WHERE expires_at < ? OR (user_id = ? AND kind = ?)",
			).run(this.now(), userId, kind);
			db.query(
				"INSERT INTO backend_email_tokens (token_hash, user_id, kind, expires_at) VALUES (?, ?, ?, ?)",
			).run(sha256(token), userId, kind, this.now() + EMAIL_TOKEN_MS[kind]);
		})();
		return token;
	}

	/** Spends the token, whatever comes next; following it proves the address, so it confirms it. */
	consumeEmailToken(token: string, kind: EmailTokenKind): BackendUser | null {
		const db = this.#db();
		return db.transaction(() => {
			const spent = db
				.query<{ user_id: string; expires_at: number }, [string, string]>(
					"DELETE FROM backend_email_tokens WHERE token_hash = ? AND kind = ? RETURNING user_id, expires_at",
				)
				.get(sha256(token), kind);
			if (!spent || spent.expires_at <= this.now()) {
				return null;
			}
			db.query(
				"UPDATE backend_users SET email_confirmed_at = COALESCE(email_confirmed_at, ?) WHERE id = ?",
			).run(this.now(), spent.user_id);
			return this.userById(spent.user_id);
		})();
	}

	touchSignIn(userId: string): void {
		this.#db()
			.query("UPDATE backend_users SET last_sign_in_at = ? WHERE id = ?")
			.run(this.now(), userId);
	}

	/** Derived, not random: a retried refresh within the grace interval gets the same answer. */
	#childToken(parent: string): string {
		return createHmac("sha256", this.#refreshKey)
			.update(parent)
			.digest("base64url");
	}

	#issueRefreshToken(
		sessionId: string,
		token = randomBytes(32).toString("base64url"),
	): string {
		this.#db()
			.query(
				"INSERT INTO backend_refresh_tokens (token_hash, session_id, expires_at) VALUES (?, ?, ?)",
			)
			.run(sha256(token), sessionId, this.now() + REFRESH_TOKEN_MS);
		return token;
	}

	#prune(): void {
		const db = this.#db();
		// A spent token is kept until its own expiry, so a replay is still caught.
		db.query(
			`DELETE FROM backend_refresh_tokens WHERE token_hash IN (
				SELECT token_hash FROM backend_refresh_tokens WHERE expires_at < ? LIMIT 500
			)`,
		).run(this.now());
		db.run(
			`DELETE FROM backend_sessions WHERE id IN (
				SELECT s.id FROM backend_sessions s
				WHERE NOT EXISTS (SELECT 1 FROM backend_refresh_tokens t WHERE t.session_id = s.id)
				LIMIT 100
			)`,
		);
	}

	createSession(userId: string): IssuedSession {
		const db = this.#db();
		return db.transaction(() => {
			this.#prune();
			const sessionId = randomUUID();
			db.query(
				"INSERT INTO backend_sessions (id, user_id, created_at) VALUES (?, ?, ?)",
			).run(sessionId, userId, this.now());
			return {
				userId,
				sessionId,
				refreshToken: this.#issueRefreshToken(sessionId),
			};
		})();
	}

	/**
	 * Single use: a spent token presented again revokes its whole session,
	 * unless it was spent within the grace interval and its successor is still
	 * the live one, which is then handed out again.
	 */
	rotateRefreshToken(token: string): RefreshOutcome {
		const db = this.#db();
		const hash = sha256(token);
		return db.transaction((): RefreshOutcome => {
			const row = db
				.query<
					{
						session_id: string;
						revoked: number;
						revoked_at: number | null;
						expires_at: number;
						user_id: string;
					},
					[string]
				>(
					`SELECT t.session_id, t.revoked, t.revoked_at, t.expires_at, s.user_id
					 FROM backend_refresh_tokens t JOIN backend_sessions s ON s.id = t.session_id
					 WHERE t.token_hash = ?`,
				)
				.get(hash);
			if (!row) {
				return { status: "missing" };
			}
			const now = this.now();
			const child = this.#childToken(token);
			if (
				row.revoked === 1 &&
				row.revoked_at !== null &&
				now - row.revoked_at <= REFRESH_REUSE_INTERVAL_MS &&
				db
					.query<{ found: number }, [string, string, number]>(
						"SELECT 1 AS found FROM backend_refresh_tokens WHERE token_hash = ? AND session_id = ? AND revoked = 0 AND expires_at > ?",
					)
					.get(sha256(child), row.session_id, now) !== null
			) {
				return {
					status: "ok",
					userId: row.user_id,
					sessionId: row.session_id,
					refreshToken: child,
				};
			}
			if (row.revoked === 1 || row.expires_at <= now) {
				this.revokeSession(row.session_id);
				return { status: row.revoked === 1 ? "reused" : "expired" };
			}
			db.query(
				"UPDATE backend_refresh_tokens SET revoked = 1, revoked_at = ? WHERE token_hash = ?",
			).run(now, hash);
			return {
				status: "ok",
				userId: row.user_id,
				sessionId: row.session_id,
				refreshToken: this.#issueRefreshToken(row.session_id, child),
			};
		})();
	}

	/** A live session of a user who may still use the instance (not suspended, not expired). */
	sessionExists(sessionId: string, userId: string): boolean {
		return (
			this.#db()
				.query<{ found: number }, [string, string]>(
					`SELECT 1 AS found FROM backend_sessions s JOIN backend_users u ON u.id = s.user_id
					 WHERE s.id = ? AND s.user_id = ? AND u.suspended_at IS NULL`,
				)
				.get(sessionId, userId) !== null
		);
	}

	revokeSession(sessionId: string): void {
		this.#db()
			.query("DELETE FROM backend_sessions WHERE id = ?")
			.run(sessionId);
	}

	/** Every session of the user, except `keepSessionId` when given. */
	revokeUserSessions(userId: string, keepSessionId: string | null): void {
		this.#db()
			.query("DELETE FROM backend_sessions WHERE user_id = ? AND id IS NOT ?")
			.run(userId, keepSessionId);
	}
}
