import type { Database } from "bun:sqlite";
import { randomInt } from "node:crypto";
import type { DatabaseService } from "#lib/services/database.service.js";
import { DAY_MS } from "./accounts.ts";
import {
	claimDiscount,
	type DiscountLookup,
	lookupDiscount,
	migrateVouchers,
	releaseDiscount,
} from "./vouchers.ts";

// Times are unix ms, amounts whole rupiah. An order outlives its account: the
// email stays as the record of who paid. `amount` is what was charged, after
// the discount code in `voucher_code`, if any. `link_id` is BinderPay's id for
// the order: a QRIS contract id, or a Payment Link's id on older orders (those
// have no `qr_content`). `pay_amount` is what the QR code asks for, BinderPay's
// fee included.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS backend_payments (
	order_id    TEXT PRIMARY KEY,
	user_id     TEXT REFERENCES backend_users (id) ON DELETE SET NULL,
	email       TEXT NOT NULL,
	package_id  TEXT NOT NULL,
	days        INTEGER NOT NULL,
	amount      INTEGER NOT NULL,
	status      TEXT NOT NULL,
	link_id     TEXT,
	created_at  INTEGER NOT NULL,
	paid_at     INTEGER,
	voucher_code TEXT,
	qr_content  TEXT,
	qr_expires_at INTEGER,
	pay_amount  INTEGER
);
CREATE INDEX IF NOT EXISTS backend_payments_link ON backend_payments (link_id);
CREATE INDEX IF NOT EXISTS backend_payments_user ON backend_payments (user_id, created_at);
`;

function migrate(db: Database): void {
	db.run(SCHEMA);
	const columns = db
		.query<{ name: string }, []>("PRAGMA table_info(backend_payments)")
		.all();
	for (const [name, type] of [
		["voucher_code", "TEXT"],
		["qr_content", "TEXT"],
		["qr_expires_at", "INTEGER"],
		["pay_amount", "INTEGER"],
	] as const) {
		if (!columns.some((column) => column.name === name)) {
			db.run(`ALTER TABLE backend_payments ADD COLUMN ${name} ${type}`);
		}
	}
	db.run(
		"CREATE INDEX IF NOT EXISTS backend_payments_voucher ON backend_payments (voucher_code)",
	);
	// A checkout claims its discount code in the same transaction.
	migrateVouchers(db);
}

/** `pending` until the gateway says otherwise; only `pending` ever changes. */
export type OrderStatus = "pending" | "paid" | "expired" | "cancelled";

export interface PaymentOrder {
	orderId: string;
	userId: string | null;
	email: string;
	packageId: string;
	days: number;
	amount: number;
	status: OrderStatus;
	linkId: string | null;
	createdAt: number;
	paidAt: number | null;
	/** The discount code the amount was taken off by. */
	voucherCode: string | null;
	/** The QRIS code to scan; null on an order opened as a Payment Link. */
	qr: { content: string; expiresAt: number; amount: number } | null;
}

interface OrderRow {
	order_id: string;
	user_id: string | null;
	email: string;
	package_id: string;
	days: number;
	amount: number;
	status: OrderStatus;
	link_id: string | null;
	created_at: number;
	paid_at: number | null;
	voucher_code: string | null;
	qr_content: string | null;
	qr_expires_at: number | null;
	pay_amount: number | null;
}

const fromRow = (row: OrderRow): PaymentOrder => ({
	orderId: row.order_id,
	userId: row.user_id,
	email: row.email,
	packageId: row.package_id,
	days: row.days,
	amount: row.amount,
	status: row.status,
	linkId: row.link_id,
	createdAt: row.created_at,
	paidAt: row.paid_at,
	voucherCode: row.voucher_code,
	qr:
		row.qr_content === null
			? null
			: {
					content: row.qr_content,
					expiresAt: row.qr_expires_at ?? row.created_at,
					amount: row.pay_amount ?? row.amount,
				},
});

export type SettleOutcome =
	| { ok: true; expiresAt: number | null }
	| { ok: false; reason: "unknown" | "settled" | "amount" };

/**
 * Orders for watch-time packages. Paying one marks it and moves the account's
 * end in one transaction, so a webhook that arrives twice (or races the
 * buyer's own status check) adds the days once.
 */
export class BackendPayments {
	#migrated: Database | null = null;

	constructor(
		private readonly database: Pick<DatabaseService, "connect">,
		private readonly now: () => number = Date.now,
	) {}

	#db(): Database {
		const db = this.database.connect();
		if (this.#migrated !== db) {
			migrate(db);
			this.#migrated = db;
		}
		return db;
	}

	/** The discount `input` gives `userId` on a checkout. Reads only. */
	discountFor(userId: string, input: string): DiscountLookup {
		return lookupDiscount(this.#db(), userId, input, this.now());
	}

	/**
	 * A new pending order; its id is what the gateway echoes back. With a
	 * `voucherCode`, the code is claimed for the buyer in the same transaction:
	 * null when someone else has it by now.
	 */
	create(order: {
		userId: string;
		email: string;
		packageId: string;
		days: number;
		amount: number;
		voucherCode?: string | null;
	}): PaymentOrder | null {
		const now = this.now();
		const orderId = `CNV-${now.toString(36).toUpperCase()}-${randomInt(36 ** 4)
			.toString(36)
			.toUpperCase()
			.padStart(4, "0")}`;
		const voucherCode = order.voucherCode ?? null;
		const db = this.#db();
		const created = db.transaction((): boolean => {
			if (voucherCode !== null && !claimDiscount(db, order, voucherCode, now)) {
				return false;
			}
			db.query(
				`INSERT INTO backend_payments (order_id, user_id, email, package_id, days, amount, status, created_at, voucher_code)
				 VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
			).run(
				orderId,
				order.userId,
				order.email,
				order.packageId,
				order.days,
				order.amount,
				now,
				voucherCode,
			);
			return true;
		})();
		return created ? this.get(orderId) : null;
	}

	/** The QRIS code BinderPay made for the order. */
	attachQris(
		orderId: string,
		qris: {
			contractId: string;
			qrContent: string;
			expiresAt: number;
			amount: number;
		},
	): void {
		this.#db()
			.query(
				`UPDATE backend_payments
				 SET link_id = ?, qr_content = ?, qr_expires_at = ?, pay_amount = ?
				 WHERE order_id = ?`,
			)
			.run(
				qris.contractId,
				qris.qrContent,
				qris.expiresAt,
				Math.round(qris.amount),
				orderId,
			);
	}

	get(orderId: string): PaymentOrder | null {
		const row = this.#db()
			.query<OrderRow, [string]>(
				"SELECT * FROM backend_payments WHERE order_id = ?",
			)
			.get(orderId);
		return row ? fromRow(row) : null;
	}

	/**
	 * The buyer's unpaid QRIS code for this package and discount code that is
	 * still payable after `until`: a reopened checkout shows it again rather
	 * than opening a second order (whose discount code the first one holds).
	 */
	openQris(
		userId: string,
		packageId: string,
		voucherCode: string | null,
		until: number,
	): PaymentOrder | null {
		const row = this.#db()
			.query<OrderRow, [string, string, string | null, number]>(
				`SELECT * FROM backend_payments
				 WHERE user_id = ? AND package_id = ? AND voucher_code IS ?
				   AND status = 'pending' AND qr_content IS NOT NULL AND qr_expires_at > ?
				 ORDER BY created_at DESC LIMIT 1`,
			)
			.get(userId, packageId, voucherCode, until);
		return row ? fromRow(row) : null;
	}

	byLink(linkId: string): PaymentOrder | null {
		const row = this.#db()
			.query<OrderRow, [string]>(
				"SELECT * FROM backend_payments WHERE link_id = ?",
			)
			.get(linkId);
		return row ? fromRow(row) : null;
	}

	/**
	 * Orders still waiting on the gateway, with a checkout link, opened at or
	 * after `since`: oldest first, for the background recheck.
	 */
	pending(since: number, limit = 50): PaymentOrder[] {
		return this.#db()
			.query<OrderRow, [number, number]>(
				`SELECT * FROM backend_payments
				 WHERE status = 'pending' AND link_id IS NOT NULL AND created_at >= ?
				 ORDER BY created_at, order_id LIMIT ?`,
			)
			.all(since, limit)
			.map(fromRow);
	}

	/** Newest first, for the admin. */
	list(limit = 100): PaymentOrder[] {
		return this.#db()
			.query<OrderRow, [number]>(
				"SELECT * FROM backend_payments ORDER BY created_at DESC, order_id LIMIT ?",
			)
			.all(limit)
			.map(fromRow);
	}

	/**
	 * The gateway confirmed `amount` for the order: it becomes paid and its
	 * days are added from the account's current end, or from now once that has
	 * passed. An account with no end keeps none; one deleted since still marks
	 * the order paid, as the record of the money.
	 */
	markPaid(orderId: string, amount: number): SettleOutcome {
		const db = this.#db();
		return db.transaction((): SettleOutcome => {
			const order = db
				.query<OrderRow, [string]>(
					"SELECT * FROM backend_payments WHERE order_id = ?",
				)
				.get(orderId);
			if (!order) {
				return { ok: false, reason: "unknown" };
			}
			if (order.status !== "pending") {
				return { ok: false, reason: "settled" };
			}
			if (amount < order.amount) {
				return { ok: false, reason: "amount" };
			}
			const now = this.now();
			db.query(
				"UPDATE backend_payments SET status = 'paid', paid_at = ? WHERE order_id = ?",
			).run(now, orderId);
			const user = order.user_id
				? db
						.query<{ expires_at: number | null }, [string]>(
							"SELECT expires_at FROM backend_users WHERE id = ?",
						)
						.get(order.user_id)
				: null;
			if (!user || user.expires_at === null) {
				return { ok: true, expiresAt: null };
			}
			const expiresAt = Math.max(now, user.expires_at) + order.days * DAY_MS;
			db.query(
				"UPDATE backend_users SET expires_at = ?, updated_at = ? WHERE id = ?",
			).run(expiresAt, now, order.user_id);
			return { ok: true, expiresAt };
		})();
	}

	/**
	 * A pending order the gateway gave up on (expired, cancelled). Its discount
	 * code goes back to the buyer's pool, unless another checkout holds it.
	 */
	close(orderId: string, status: "expired" | "cancelled"): boolean {
		const db = this.#db();
		return db.transaction((): boolean => {
			const order = db
				.query<
					{ voucher_code: string | null; user_id: string | null },
					[string]
				>(
					"SELECT voucher_code, user_id FROM backend_payments WHERE order_id = ? AND status = 'pending'",
				)
				.get(orderId);
			if (!order) {
				return false;
			}
			db.query("UPDATE backend_payments SET status = ? WHERE order_id = ?").run(
				status,
				orderId,
			);
			if (order.voucher_code !== null && order.user_id !== null) {
				releaseDiscount(db, order.voucher_code, order.user_id);
			}
			return true;
		})();
	}
}
