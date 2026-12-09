import type { Database } from "bun:sqlite";
import { randomInt } from "node:crypto";
import type { DatabaseService } from "#lib/services/database.service.js";
import { DAY_MS } from "./accounts.ts";

// Times are unix ms. A code is kept as typed back to the admin (they hand it
// out), in its canonical form: upper case, grouped by dashes. A discount code
// has `discount_percent` and no days; a checkout that holds it is a use, given
// back if that order is never paid. A code serves up to `max_uses` people,
// each once, until `expires_at` (null: never). The `redeemed_*` columns are
// the single use of a code made before uses had a table of their own: moved
// there, then cleared.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS backend_vouchers (
	code         TEXT PRIMARY KEY,
	days         INTEGER NOT NULL,
	note         TEXT,
	created_at   INTEGER NOT NULL,
	created_by   TEXT NOT NULL,
	redeemed_by  TEXT REFERENCES backend_users (id) ON DELETE SET NULL,
	redeemed_email TEXT,
	redeemed_at  INTEGER,
	discount_percent INTEGER,
	max_uses     INTEGER NOT NULL DEFAULT 1,
	expires_at   INTEGER
);
CREATE TABLE IF NOT EXISTS backend_voucher_uses (
	code     TEXT NOT NULL REFERENCES backend_vouchers (code) ON DELETE CASCADE,
	user_id  TEXT REFERENCES backend_users (id) ON DELETE SET NULL,
	email    TEXT,
	used_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS backend_voucher_uses_by_user
	ON backend_voucher_uses (code, user_id);
`;

/** Columns a table made by an earlier release lacks, with their definitions. */
const ADDED_COLUMNS: [string, string][] = [
	["discount_percent", "INTEGER"],
	["max_uses", "INTEGER NOT NULL DEFAULT 1"],
	["expires_at", "INTEGER"],
];

/**
 * Creates the tables, adds the columns an older one lacks, and moves the
 * single use an older code kept on its own row into the uses table. The
 * orders run it too: a checkout claims a code in its own transaction.
 */
export function migrateVouchers(db: Database): void {
	const columns = new Set(
		db
			.query<{ name: string }, []>("PRAGMA table_info(backend_vouchers)")
			.all()
			.map((column) => column.name),
	);
	if (columns.size > 0) {
		for (const [name, definition] of ADDED_COLUMNS) {
			if (!columns.has(name)) {
				db.run(`ALTER TABLE backend_vouchers ADD COLUMN ${name} ${definition}`);
			}
		}
	}
	db.run(SCHEMA);
	const legacy = db
		.query<{ found: number }, []>(
			"SELECT 1 AS found FROM backend_vouchers WHERE redeemed_at IS NOT NULL LIMIT 1",
		)
		.get();
	if (legacy === null) {
		return;
	}
	db.transaction(() => {
		db.run(
			`INSERT OR IGNORE INTO backend_voucher_uses (code, user_id, email, used_at)
			 SELECT code, redeemed_by, redeemed_email, redeemed_at
			 FROM backend_vouchers WHERE redeemed_at IS NOT NULL`,
		);
		db.run(
			`UPDATE backend_vouchers SET redeemed_by = NULL, redeemed_email = NULL, redeemed_at = NULL
			 WHERE redeemed_at IS NOT NULL`,
		);
	})();
}

// No 0/O, 1/I/L: a code is read off a screen and typed in by hand.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const GROUPS = 3;
const GROUP_LENGTH = 4;
const CODE_PATTERN = new RegExp(
	`^[${ALPHABET}]{${GROUP_LENGTH}}(-[${ALPHABET}]{${GROUP_LENGTH}}){${GROUPS - 1}}$`,
);

export {
	MAX_VOUCHER_BATCH,
	MAX_VOUCHER_DAYS,
	MAX_VOUCHER_USES,
} from "./voucher-limits.ts";

export interface VoucherUse {
	/** Kept after the account is gone. */
	email: string | null;
	at: number;
}

export interface Voucher {
	code: string;
	/** 0 for a discount code. */
	days: number;
	/** Percent off one package; null for a days code. */
	percent: number | null;
	note: string | null;
	createdAt: number;
	createdBy: string;
	/** How many people may use it, each once. */
	maxUses: number;
	/** When it stops working; null: never. */
	expiresAt: number | null;
	/** Who used it, oldest first. A discount held by an unpaid checkout counts. */
	uses: VoucherUse[];
	/** The latest use, or null for none. */
	redeemedEmail: string | null;
	redeemedAt: number | null;
}

/** A batch's note for the admin, how many each code serves, and until when (null: no end). */
export interface VoucherOptions {
	note?: string | null;
	maxUses?: number;
	expiresAt?: number | null;
}

/**
 * Why a code can't be used by this person now. `expired`: past its end;
 * `full`: every use taken; `used`: they used it already.
 */
export type VoucherProblem = "invalid" | "expired" | "full" | "used";

/** Why a code did not extend anything. `discount`: it is for a checkout. */
export type RedeemRefusal = VoucherProblem | "unlimited" | "discount";

/** What a code makes `days` vouchers worth, or a discount's percent. */
export type VoucherGrant = number | { percent: number };

/** Why a code takes nothing off a checkout. `days`: it is redeemed on its own. */
export type DiscountRefusal = VoucherProblem | "days";

export type DiscountLookup =
	| { ok: true; code: string; percent: number }
	| { ok: false; reason: DiscountRefusal };

export type RedeemOutcome =
	| { ok: true; days: number; expiresAt: number }
	| { ok: false; reason: RedeemRefusal };

/** `abcd efgh-ijkl` → `ABCD-EFGH-IJKL`; null when it can't be a code at all. */
export function normalizeVoucherCode(input: string): string | null {
	const bare = input.toUpperCase().replace(/[\s-]/g, "");
	if (bare.length !== GROUPS * GROUP_LENGTH) {
		return null;
	}
	const grouped = bare.match(new RegExp(`.{${GROUP_LENGTH}}`, "g"))?.join("-");
	return grouped && CODE_PATTERN.test(grouped) ? grouped : null;
}

function newCode(): string {
	const groups: string[] = [];
	for (let group = 0; group < GROUPS; group += 1) {
		let part = "";
		for (let index = 0; index < GROUP_LENGTH; index += 1) {
			part += ALPHABET[randomInt(ALPHABET.length)];
		}
		groups.push(part);
	}
	return groups.join("-");
}

/** A code as one person stands with it. `mine`: they have a use of it already. */
interface CodeState {
	days: number;
	discount_percent: number | null;
	max_uses: number;
	expires_at: number | null;
	uses: number;
	mine: 0 | 1;
}

function codeState(
	db: Database,
	code: string,
	userId: string,
): CodeState | null {
	return db
		.query<CodeState, { $code: string; $user: string }>(
			`SELECT days, discount_percent, max_uses, expires_at,
				(SELECT count(*) FROM backend_voucher_uses u WHERE u.code = v.code) AS uses,
				EXISTS (
					SELECT 1 FROM backend_voucher_uses u WHERE u.code = v.code AND u.user_id = $user
				) AS mine
			 FROM backend_vouchers v WHERE code = $code`,
		)
		.get({ $code: code, $user: userId });
}

/** Why a new use of the code would be refused now, or null when it would not. */
function newUseProblem(state: CodeState, now: number): VoucherProblem | null {
	if (state.mine === 1) {
		return "used";
	}
	if (state.expires_at !== null && state.expires_at <= now) {
		return "expired";
	}
	return state.uses >= state.max_uses ? "full" : null;
}

function addUse(
	db: Database,
	code: string,
	user: { userId: string; email: string },
	now: number,
): void {
	db.query(
		"INSERT INTO backend_voucher_uses (code, user_id, email, used_at) VALUES (?, ?, ?, ?)",
	).run(code, user.userId, user.email, now);
}

/**
 * The discount `input` gives `userId` on a checkout. A use their own unpaid
 * checkout holds still counts as theirs to try again with (they went back);
 * one a paid order spent does not.
 */
function discountState(
	db: Database,
	userId: string,
	input: string,
	now: number,
): { lookup: DiscountLookup; held: boolean } {
	const code = normalizeVoucherCode(input);
	const state = code === null ? null : codeState(db, code, userId);
	if (!(code && state)) {
		return { lookup: { ok: false, reason: "invalid" }, held: false };
	}
	if (state.discount_percent === null) {
		return { lookup: { ok: false, reason: "days" }, held: false };
	}
	const spent =
		db
			.query<{ found: number }, [string, string]>(
				"SELECT 1 AS found FROM backend_payments WHERE voucher_code = ? AND user_id = ? AND status = 'paid'",
			)
			.get(code, userId) !== null;
	const held = state.mine === 1 && !spent;
	const problem = newUseProblem(
		held ? { ...state, mine: 0, uses: 0 } : state,
		now,
	);
	return {
		lookup:
			problem === null
				? { ok: true, code, percent: state.discount_percent }
				: { ok: false, reason: problem },
		held,
	};
}

/** The discount `input` gives `userId` on a checkout. Reads only. */
export function lookupDiscount(
	db: Database,
	userId: string,
	input: string,
	now: number,
): DiscountLookup {
	return discountState(db, userId, input, now).lookup;
}

/**
 * Takes a use of the discount code for the buyer, inside the checkout's
 * transaction. False when it can't be had by now (taken, expired). The
 * caller's own transaction makes two tabs racing for the last use a race
 * only one wins.
 */
export function claimDiscount(
	db: Database,
	buyer: { userId: string; email: string },
	code: string,
	now: number,
): boolean {
	const { lookup, held } = discountState(db, buyer.userId, code, now);
	if (!lookup.ok) {
		return false;
	}
	if (!held) {
		addUse(db, lookup.code, buyer, now);
	}
	return true;
}

/** Gives the buyer's use of a discount code back, once none of their unpaid or paid checkouts holds it. */
export function releaseDiscount(
	db: Database,
	code: string,
	userId: string,
): void {
	db.query(
		`DELETE FROM backend_voucher_uses
		 WHERE code = $code AND user_id = $user AND NOT EXISTS (
			SELECT 1 FROM backend_payments
			WHERE voucher_code = $code AND user_id = $user AND status IN ('pending', 'paid')
		 )`,
	).run({ $code: code, $user: userId });
}

interface VoucherRow {
	code: string;
	days: number;
	discount_percent: number | null;
	note: string | null;
	created_at: number;
	created_by: string;
	max_uses: number;
	expires_at: number | null;
}

/**
 * Codes an admin hands out, each adding days to the access period of up to
 * `max_uses` accounts, once each, until it expires. Redeeming takes a use and
 * moves the end in one transaction, so a code raced from two tabs extends one
 * account once, and the last use goes to one of two racing accounts.
 */
export class BackendVouchers {
	#migrated: Database | null = null;

	constructor(
		private readonly database: Pick<DatabaseService, "connect">,
		private readonly now: () => number = Date.now,
	) {}

	#db(): Database {
		const db = this.database.connect();
		if (this.#migrated !== db) {
			migrateVouchers(db);
			this.#migrated = db;
		}
		return db;
	}

	/**
	 * `count` new codes, newest first in `list()`: each worth `grant` days, or
	 * `{ percent }` off one package at checkout, for up to `maxUses` people
	 * (one by default) until `expiresAt` (none by default).
	 */
	generate(
		count: number,
		grant: VoucherGrant,
		createdBy: string,
		{ note = null, maxUses = 1, expiresAt = null }: VoucherOptions = {},
	): string[] {
		const db = this.#db();
		const [days, percent] =
			typeof grant === "number" ? [grant, null] : [0, grant.percent];
		const insert = db.query(
			`INSERT OR IGNORE INTO backend_vouchers
			 (code, days, note, created_at, created_by, discount_percent, max_uses, expires_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		);
		const codes: string[] = [];
		db.transaction(() => {
			while (codes.length < count) {
				const code = newCode();
				// 31^12 codes: a clash is a retry, not an error.
				const { changes } = insert.run(
					code,
					days,
					note,
					this.now(),
					createdBy,
					percent,
					maxUses,
					expiresAt,
				);
				if (changes > 0) {
					codes.push(code);
				}
			}
		})();
		return codes;
	}

	list(): Voucher[] {
		const db = this.#db();
		const uses = new Map<string, VoucherUse[]>();
		for (const use of db
			.query<{ code: string; email: string | null; used_at: number }, []>(
				"SELECT code, email, used_at FROM backend_voucher_uses ORDER BY used_at, rowid",
			)
			.all()) {
			const list = uses.get(use.code) ?? [];
			list.push({ email: use.email, at: use.used_at });
			uses.set(use.code, list);
		}
		return db
			.query<VoucherRow, []>(
				"SELECT code, days, discount_percent, note, created_at, created_by, max_uses, expires_at FROM backend_vouchers ORDER BY created_at DESC, code",
			)
			.all()
			.map((row) => {
				const used = uses.get(row.code) ?? [];
				const latest = used.at(-1) ?? null;
				return {
					code: row.code,
					days: row.days,
					percent: row.discount_percent,
					note: row.note,
					createdAt: row.created_at,
					createdBy: row.created_by,
					maxUses: row.max_uses,
					expiresAt: row.expires_at,
					uses: used,
					redeemedEmail: latest?.email ?? null,
					redeemedAt: latest?.at ?? null,
				};
			});
	}

	/** Only a code nobody used can be withdrawn; a used one stays as the record. */
	delete(code: string): boolean {
		return (
			this.#db()
				.query(
					"DELETE FROM backend_vouchers WHERE code = ? AND NOT EXISTS (SELECT 1 FROM backend_voucher_uses WHERE code = ?)",
				)
				.run(code, code).changes > 0
		);
	}

	/**
	 * Adds the code's days from the current end, or from now once that has
	 * passed. An account with no end leaves the code as it was.
	 */
	redeem(userId: string, input: string): RedeemOutcome {
		const code = normalizeVoucherCode(input);
		if (code === null) {
			return { ok: false, reason: "invalid" };
		}
		const db = this.#db();
		return db.transaction((): RedeemOutcome => {
			const user = db
				.query<{ email: string; expires_at: number | null }, [string]>(
					"SELECT email, expires_at FROM backend_users WHERE id = ?",
				)
				.get(userId);
			const voucher = codeState(db, code, userId);
			if (!(user && voucher)) {
				return { ok: false, reason: "invalid" };
			}
			if (voucher.discount_percent !== null) {
				return { ok: false, reason: "discount" };
			}
			const now = this.now();
			const problem = newUseProblem(voucher, now);
			if (problem !== null) {
				return { ok: false, reason: problem };
			}
			if (user.expires_at === null) {
				return { ok: false, reason: "unlimited" };
			}
			const expiresAt = Math.max(now, user.expires_at) + voucher.days * DAY_MS;
			addUse(db, code, { userId, email: user.email }, now);
			db.query(
				"UPDATE backend_users SET expires_at = ?, updated_at = ? WHERE id = ?",
			).run(expiresAt, now, userId);
			return { ok: true, days: voucher.days, expiresAt };
		})();
	}
}
