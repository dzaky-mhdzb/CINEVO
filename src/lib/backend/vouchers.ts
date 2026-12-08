import type { Database } from "bun:sqlite";
import { randomInt } from "node:crypto";
import type { DatabaseService } from "#lib/services/database.service.js";
import { DAY_MS } from "./accounts.ts";

// Times are unix ms. A code is kept as typed back to the admin (they hand it
// out), in its canonical form: upper case, grouped by dashes. A discount code
// has `discount_percent` and no days; it is "redeemed" by the checkout that
// holds it, and given back if that order is never paid.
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
	discount_percent INTEGER
);
`;

/**
 * Creates the table, and adds the discount column to one made before it.
 * The orders run it too: a checkout claims a code in its own transaction.
 */
export function migrateVouchers(db: Database): void {
	db.run(SCHEMA);
	const columns = db
		.query<{ name: string }, []>("PRAGMA table_info(backend_vouchers)")
		.all();
	if (!columns.some((column) => column.name === "discount_percent")) {
		db.run("ALTER TABLE backend_vouchers ADD COLUMN discount_percent INTEGER");
	}
}

// No 0/O, 1/I/L: a code is read off a screen and typed in by hand.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const GROUPS = 3;
const GROUP_LENGTH = 4;
const CODE_PATTERN = new RegExp(
	`^[${ALPHABET}]{${GROUP_LENGTH}}(-[${ALPHABET}]{${GROUP_LENGTH}}){${GROUPS - 1}}$`,
);

export const MAX_VOUCHER_BATCH = 100;
export const MAX_VOUCHER_DAYS = 3650;

export interface Voucher {
	code: string;
	/** 0 for a discount code. */
	days: number;
	/** Percent off one package; null for a days code. */
	percent: number | null;
	note: string | null;
	createdAt: number;
	createdBy: string;
	/** Who used it, kept after the account is gone. */
	redeemedEmail: string | null;
	redeemedAt: number | null;
}

/** Why a code did not extend anything. `discount`: it is for a checkout. */
export type RedeemRefusal = "invalid" | "unlimited" | "discount";

/** What a code makes `days` vouchers worth, or a discount's percent. */
export type VoucherGrant = number | { percent: number };

/** Why a code takes nothing off a checkout. `days`: it is redeemed on its own. */
export type DiscountRefusal = "invalid" | "days";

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

// A discount code `userId` may put on a checkout: one nobody has, or one this
// user's own unpaid checkout already holds (they went back and tried again).
const USABLE_BY = `discount_percent IS NOT NULL AND (redeemed_at IS NULL OR (
	redeemed_by = $user AND NOT EXISTS (
		SELECT 1 FROM backend_payments WHERE voucher_code = $code AND status = 'paid'
	)
))`;

/** The discount `input` gives `userId` on a checkout. Reads only. */
export function lookupDiscount(
	db: Database,
	userId: string,
	input: string,
): DiscountLookup {
	const code = normalizeVoucherCode(input);
	if (code === null) {
		return { ok: false, reason: "invalid" };
	}
	const row = db
		.query<
			{
				discount_percent: number | null;
				redeemed_at: number | null;
				usable: 0 | 1;
			},
			{ $code: string; $user: string }
		>(
			`SELECT discount_percent, redeemed_at, (${USABLE_BY}) AS usable
			 FROM backend_vouchers WHERE code = $code`,
		)
		.get({ $code: code, $user: userId });
	if (!row) {
		return { ok: false, reason: "invalid" };
	}
	if (row.discount_percent === null) {
		return { ok: false, reason: row.redeemed_at === null ? "days" : "invalid" };
	}
	return row.usable === 1
		? { ok: true, code, percent: row.discount_percent }
		: { ok: false, reason: "invalid" };
}

/**
 * Marks the discount code as the buyer's, inside the checkout's transaction.
 * False when someone else has it by now. The caller's own transaction makes
 * two tabs claiming one code a race only one wins.
 */
export function claimDiscount(
	db: Database,
	buyer: { userId: string; email: string },
	code: string,
	now: number,
): boolean {
	return (
		db
			.query(
				`UPDATE backend_vouchers
				 SET redeemed_by = $user, redeemed_email = $email, redeemed_at = $now
				 WHERE code = $code AND ${USABLE_BY}`,
			)
			.run({
				$user: buyer.userId,
				$email: buyer.email,
				$now: now,
				$code: code,
			}).changes > 0
	);
}

/** Gives a discount code back, once no unpaid or paid checkout holds it. */
export function releaseDiscount(db: Database, code: string): void {
	db.query(
		`UPDATE backend_vouchers
		 SET redeemed_by = NULL, redeemed_email = NULL, redeemed_at = NULL
		 WHERE code = $code AND discount_percent IS NOT NULL AND NOT EXISTS (
			SELECT 1 FROM backend_payments
			WHERE voucher_code = $code AND status IN ('pending', 'paid')
		 )`,
	).run({ $code: code });
}

interface VoucherRow {
	code: string;
	days: number;
	discount_percent: number | null;
	note: string | null;
	created_at: number;
	created_by: string;
	redeemed_email: string | null;
	redeemed_at: number | null;
}

/**
 * Codes an admin hands out, each adding days to one account's access period
 * once. Redeeming claims the code and moves the end in one transaction, so a
 * code raced from two tabs extends one account once.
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
	 * `{ percent }` off one package at checkout.
	 */
	generate(
		count: number,
		grant: VoucherGrant,
		createdBy: string,
		note: string | null,
	): string[] {
		const db = this.#db();
		const [days, percent] =
			typeof grant === "number" ? [grant, null] : [0, grant.percent];
		const insert = db.query(
			"INSERT OR IGNORE INTO backend_vouchers (code, days, note, created_at, created_by, discount_percent) VALUES (?, ?, ?, ?, ?, ?)",
		);
		const codes: string[] = [];
		db.transaction(() => {
			while (codes.length < count) {
				const code = newCode();
				// 31^12 codes: a clash is a retry, not an error.
				if (
					insert.run(code, days, note, this.now(), createdBy, percent).changes >
					0
				) {
					codes.push(code);
				}
			}
		})();
		return codes;
	}

	list(): Voucher[] {
		return this.#db()
			.query<VoucherRow, []>(
				"SELECT code, days, discount_percent, note, created_at, created_by, redeemed_email, redeemed_at FROM backend_vouchers ORDER BY created_at DESC, code",
			)
			.all()
			.map((row) => ({
				code: row.code,
				days: row.days,
				percent: row.discount_percent,
				note: row.note,
				createdAt: row.created_at,
				createdBy: row.created_by,
				redeemedEmail: row.redeemed_email,
				redeemedAt: row.redeemed_at,
			}));
	}

	/** Only an unused code can be withdrawn; a used one stays as the record. */
	delete(code: string): boolean {
		return (
			this.#db()
				.query(
					"DELETE FROM backend_vouchers WHERE code = ? AND redeemed_at IS NULL",
				)
				.run(code).changes > 0
		);
	}

	/**
	 * Adds the code's days from the current end, or from now once that has
	 * passed. An account with no end keeps the code unused.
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
			const voucher = db
				.query<{ days: number; discount_percent: number | null }, [string]>(
					"SELECT days, discount_percent FROM backend_vouchers WHERE code = ? AND redeemed_at IS NULL",
				)
				.get(code);
			if (!(user && voucher)) {
				return { ok: false, reason: "invalid" };
			}
			if (voucher.discount_percent !== null) {
				return { ok: false, reason: "discount" };
			}
			if (user.expires_at === null) {
				return { ok: false, reason: "unlimited" };
			}
			const now = this.now();
			const expiresAt = Math.max(now, user.expires_at) + voucher.days * DAY_MS;
			db.query(
				"UPDATE backend_vouchers SET redeemed_by = ?, redeemed_email = ?, redeemed_at = ? WHERE code = ?",
			).run(userId, user.email, now, code);
			db.query(
				"UPDATE backend_users SET expires_at = ?, updated_at = ? WHERE id = ?",
			).run(expiresAt, now, userId);
			return { ok: true, days: voucher.days, expiresAt };
		})();
	}
}
