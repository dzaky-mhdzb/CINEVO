import type { BackendPayments, PaymentOrder } from "#lib/backend/payments.js";
import type { DiscountRefusal } from "#lib/backend/vouchers.js";
import { pooledMap } from "#lib/core/pool.js";
import {
	type BinderPayConfig,
	BinderPayError,
	cancelQris,
	createQris,
	type Fetch,
	generateMerchantKeys,
	paymentLinkStatus,
	publicKeyOf,
	qrisStatus,
} from "#lib/payments/binderpay.js";
import {
	checkPackages,
	type PackageInput,
	type PackageProblem,
	type PricePackage,
	parseStoredPackages,
	payablePrice,
	voucherPrice,
} from "#lib/payments/packages.js";
import { SecretBox } from "#lib/server/secret-box.js";
import { type DisposableService, serviceToken } from "./container.ts";
import type { DatabaseService } from "./database.service.ts";
import type { Logger } from "./logger.service.ts";

export const PAYMENTS = serviceToken<PaymentsService>("PaymentsService");

const PACKAGES_KEY = "payments.packages";
const GATEWAY_KEY = "payments.binderpay";
const KEY_CONTEXT = "binderpay.private_key";
/** How long a QRIS code stays payable. */
const QRIS_EXPIRY_MS = 30 * 60_000;
/** After its end, how long an unpaid code that BinderPay won't cancel stays open. */
const QRIS_GRACE_MS = 15 * 60_000;
/** A code with less left than this isn't shown again: a fresh one is made. */
const QRIS_REUSE_MARGIN_MS = 3 * 60_000;
/** How often unsettled orders are asked about, for a webhook that never came. */
const RECHECK_EVERY_MS = 2 * 60_000;
/** How long after checkout an unsettled order is still asked about. */
const RECHECK_FOR_MS = 2 * 24 * 60 * 60_000;

interface StoredGateway {
	partnerId: string;
	production: boolean;
	privateKeyEnc: string | null;
}

/** The gateway as the admin page shows it: never the private key. */
export interface GatewayView {
	partnerId: string;
	production: boolean;
	/** What to paste into BinderPay's dashboard; null until a key is set. */
	publicKey: string | null;
}

/**
 * `voucher`: the code takes nothing off (unknown, or its last use taken
 * mid-checkout); `voucher_days`: it is a days code, redeemed on its own;
 * `voucher_expired` / `voucher_full` / `voucher_used`: past its end, every
 * use taken, or this buyer's own use already spent.
 */
export type VoucherRefusal =
	| "voucher"
	| "voucher_days"
	| "voucher_expired"
	| "voucher_full"
	| "voucher_used";

export type CheckoutRefusal =
	| "disabled"
	| "package"
	| "gateway"
	| VoucherRefusal;

const VOUCHER_REFUSALS: Record<DiscountRefusal, VoucherRefusal> = {
	invalid: "voucher",
	days: "voucher_days",
	expired: "voucher_expired",
	full: "voucher_full",
	used: "voucher_used",
};

/** What a package costs this buyer, before they go to pay. */
export type Quote =
	| {
			ok: true;
			/** The package's own price, discount price included. */
			price: number;
			/** What they'll be charged: `price` less the code's percent. */
			amount: number;
			/** The code in its canonical form, and its percent; null for none. */
			voucher: { code: string; percent: number } | null;
	  }
	| { ok: false; reason: "package" | VoucherRefusal };

/** A QRIS code for the buyer to scan, on our own page. */
export interface QrisCheckout {
	orderId: string;
	/** The EMV payload the QR code encodes. */
	qrContent: string;
	/** What the code asks for, BinderPay's fee included. */
	amount: number;
	/** Unix ms. */
	expiresAt: number;
	days: number;
}

export type CheckoutOutcome =
	| ({ ok: true } & QrisCheckout)
	| { ok: false; reason: CheckoutRefusal };

/**
 * Watch-time packages sold through BinderPay. The admin sets the prices and the
 * gateway's keys; a buyer gets a dynamic QRIS code drawn on our own page, and
 * an order is only ever marked paid on BinderPay's own word, asked over a
 * signed request : never on what a webhook body claims.
 */
export interface PaymentsDeps {
	database: Pick<DatabaseService, "connect">;
	/** The session secret: the private key is sealed under a key derived from it. */
	secret: string;
	/** The built-in backend's orders, resolved late (it opens the database). */
	orders: () => BackendPayments;
	logger: Pick<Logger, "warn" | "info">;
	fetchFn?: Fetch;
	now?: () => number;
	/** Between background rechecks of unsettled orders. */
	recheckEveryMs?: number;
}

export class PaymentsService implements DisposableService {
	readonly #box: SecretBox;
	readonly #now: () => number;
	readonly #recheckEveryMs: number;
	#timer: ReturnType<typeof setInterval> | undefined;
	#rechecking: Promise<void> | null = null;

	private readonly database: Pick<DatabaseService, "connect">;
	private readonly orders: () => BackendPayments;
	private readonly logger: Pick<Logger, "warn" | "info">;
	private readonly fetchFn: Fetch;

	constructor(deps: PaymentsDeps) {
		this.database = deps.database;
		this.orders = deps.orders;
		this.logger = deps.logger;
		this.fetchFn = deps.fetchFn ?? fetch;
		this.#now = deps.now ?? Date.now;
		this.#recheckEveryMs = deps.recheckEveryMs ?? RECHECK_EVERY_MS;
		this.#box = new SecretBox(deps.secret, "cinevo binderpay key v1");
	}

	#read(key: string): string | null {
		return (
			this.database
				.connect()
				.query<{ value: string }, [string]>(
					"SELECT value FROM settings WHERE key = ?",
				)
				.get(key)?.value ?? null
		);
	}

	#write(key: string, value: string): void {
		this.database
			.connect()
			.query(
				`INSERT INTO settings (key, value) VALUES ($key, $value)
				 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
			)
			.run({ $key: key, $value: value });
	}

	packages(): PricePackage[] {
		return parseStoredPackages(this.#read(PACKAGES_KEY));
	}

	savePackages(
		input: readonly PackageInput[],
	):
		| { ok: true; packages: PricePackage[] }
		| { ok: false; problem: PackageProblem } {
		const checked = checkPackages(input);
		if (checked.ok) {
			this.#write(PACKAGES_KEY, JSON.stringify(checked.packages));
		}
		return checked;
	}

	#gateway(): StoredGateway | null {
		const raw = this.#read(GATEWAY_KEY);
		if (raw === null) {
			return null;
		}
		try {
			const value = JSON.parse(raw) as Partial<StoredGateway>;
			return {
				partnerId: typeof value.partnerId === "string" ? value.partnerId : "",
				production: value.production === true,
				privateKeyEnc:
					typeof value.privateKeyEnc === "string" ? value.privateKeyEnc : null,
			};
		} catch {
			return null;
		}
	}

	#privateKey(stored: StoredGateway | null): string | null {
		if (!stored?.privateKeyEnc) {
			return null;
		}
		try {
			return this.#box.open(KEY_CONTEXT, stored.privateKeyEnc);
		} catch {
			// The session secret changed: the key has to be set again.
			return null;
		}
	}

	#config(): BinderPayConfig | null {
		const stored = this.#gateway();
		const privateKey = this.#privateKey(stored);
		return stored?.partnerId && privateKey
			? {
					partnerId: stored.partnerId,
					privateKey,
					production: stored.production,
				}
			: null;
	}

	gatewaySettings(): GatewayView {
		const stored = this.#gateway();
		const privateKey = this.#privateKey(stored);
		return {
			partnerId: stored?.partnerId ?? "",
			production: stored?.production ?? false,
			publicKey: privateKey ? publicKeyOf(privateKey) : null,
		};
	}

	/**
	 * Saves the partner id and mode. `privateKey`: a pasted PEM, "generate" for
	 * a fresh pair made here, or null to keep the current one. False when the
	 * pasted key isn't an RSA private key.
	 */
	saveGateway(settings: {
		partnerId: string;
		production: boolean;
		privateKey: string | "generate" | null;
	}): boolean {
		const current = this.#gateway();
		let privateKeyEnc = current?.privateKeyEnc ?? null;
		if (settings.privateKey === "generate") {
			privateKeyEnc = this.#box.seal(
				KEY_CONTEXT,
				generateMerchantKeys().privateKey,
			);
		} else if (settings.privateKey !== null) {
			const pem = settings.privateKey.trim();
			if (publicKeyOf(pem) === null) {
				return false;
			}
			privateKeyEnc = this.#box.seal(KEY_CONTEXT, pem);
		}
		this.#write(
			GATEWAY_KEY,
			JSON.stringify({
				partnerId: settings.partnerId.trim(),
				production: settings.production,
				privateKeyEnc,
			} satisfies StoredGateway),
		);
		return true;
	}

	/** Whether a buyer can pay: the gateway is set up. */
	enabled(): boolean {
		return this.#config() !== null;
	}

	/** The price of `packageId` for `userId`, with `voucher` off when it is one. */
	quote(userId: string, packageId: string, voucher: string | null): Quote {
		const pkg = this.packages().find((entry) => entry.id === packageId);
		if (!pkg) {
			return { ok: false, reason: "package" };
		}
		const price = payablePrice(pkg);
		if (voucher === null || voucher.trim() === "") {
			return { ok: true, price, amount: price, voucher: null };
		}
		const discount = this.orders().discountFor(userId, voucher);
		if (!discount.ok) {
			return { ok: false, reason: VOUCHER_REFUSALS[discount.reason] };
		}
		return {
			ok: true,
			price,
			amount: voucherPrice(price, discount.percent),
			voucher: { code: discount.code, percent: discount.percent },
		};
	}

	/** `voucher`: a discount code to take off the package's price. */
	async checkout(
		buyer: { userId: string; email: string },
		{
			packageId,
			voucher = null,
		}: { packageId: string; voucher?: string | null },
		title: (days: number) => string,
	): Promise<CheckoutOutcome> {
		const config = this.#config();
		if (config === null) {
			return { ok: false, reason: "disabled" };
		}
		const quote = this.quote(buyer.userId, packageId, voucher);
		if (!quote.ok) {
			return { ok: false, reason: quote.reason };
		}
		const pkg = this.packages().find((entry) => entry.id === packageId);
		if (!pkg) {
			return { ok: false, reason: "package" };
		}
		const orders = this.orders();
		const open = orders.openQris(
			buyer.userId,
			pkg.id,
			quote.voucher?.code ?? null,
			this.#now() + QRIS_REUSE_MARGIN_MS,
		);
		if (open?.qr) {
			return {
				ok: true,
				orderId: open.orderId,
				qrContent: open.qr.content,
				amount: open.qr.amount,
				expiresAt: open.qr.expiresAt,
				days: open.days,
			};
		}
		const order = orders.create({
			userId: buyer.userId,
			email: buyer.email,
			packageId: pkg.id,
			days: pkg.days,
			amount: quote.amount,
			voucherCode: quote.voucher?.code ?? null,
		});
		// Someone else claimed the code between the quote and now.
		if (order === null) {
			return { ok: false, reason: "voucher" };
		}
		try {
			const qris = await createQris(config, this.fetchFn, {
				orderId: order.orderId,
				amount: order.amount,
				expiresAt: new Date(this.#now() + QRIS_EXPIRY_MS),
				// ASCII only: the dashboard label, not something a buyer reads.
				description: `${title(pkg.days)} ${order.orderId}`
					.normalize("NFKD")
					.replace(/[^\x20-\x7e]/g, ""),
			});
			orders.attachQris(order.orderId, qris);
			this.watch();
			return {
				ok: true,
				orderId: order.orderId,
				qrContent: qris.qrContent,
				amount: qris.amount,
				expiresAt: qris.expiresAt,
				days: pkg.days,
			};
		} catch (error) {
			orders.close(order.orderId, "cancelled");
			this.logger.warn("BinderPay refused the checkout", {
				orderId: order.orderId,
				status: error instanceof BinderPayError ? error.status : null,
				code: error instanceof BinderPayError ? error.code : null,
				error: error instanceof Error ? error.message : String(error),
			});
			return { ok: false, reason: "gateway" };
		}
	}

	/**
	 * Brings a pending order in line with BinderPay: paid adds the days,
	 * expired or cancelled closes it. Returns the order as it stands.
	 */
	async sync(order: PaymentOrder): Promise<PaymentOrder> {
		const config = this.#config();
		const linkId = order.linkId;
		if (order.status !== "pending" || !linkId || config === null) {
			return order;
		}
		try {
			const { status, amount } = order.qr
				? await qrisStatus(config, this.fetchFn, {
						orderId: order.orderId,
						contractId: linkId,
					})
				: await paymentLinkStatus(config, this.fetchFn, linkId);
			if (status === "paid") {
				this.#settle(order, amount);
			} else if (status === "expired" || status === "cancelled") {
				this.orders().close(order.orderId, status);
			} else if (order.qr && this.#now() > order.qr.expiresAt) {
				await this.#expire(config, order, linkId, order.qr.expiresAt);
			}
		} catch (error) {
			this.logger.warn("BinderPay status check failed", {
				orderId: order.orderId,
				error: error instanceof Error ? error.message : String(error),
			});
		}
		return this.orders().get(order.orderId) ?? order;
	}

	/** BinderPay says paid: the order's days are added, once. */
	#settle(order: PaymentOrder, amount: number | null): void {
		const settled = this.orders().markPaid(
			order.orderId,
			amount ?? order.amount,
		);
		if (settled.ok) {
			this.logger.info("Payment received", {
				orderId: order.orderId,
				days: order.days,
			});
		} else if (settled.reason === "amount") {
			this.logger.warn("BinderPay paid less than the order", {
				orderId: order.orderId,
				amount,
			});
		}
	}

	/**
	 * An unpaid code past its end: withdrawn at BinderPay, so a late scan can't
	 * pay for an order we closed. A refused cancel may mean it was paid in the
	 * last second: the next pass asks again, and only gives up once no payment
	 * can still be on its way.
	 */
	async #expire(
		config: BinderPayConfig,
		order: PaymentOrder,
		contractId: string,
		expiresAt: number,
	): Promise<void> {
		const withdrawn = await cancelQris(config, this.fetchFn, {
			orderId: order.orderId,
			contractId,
		}).then(
			() => true,
			() => false,
		);
		if (withdrawn || this.#now() > expiresAt + QRIS_GRACE_MS) {
			this.orders().close(order.orderId, "expired");
		}
	}

	/** A webhook named this link or order: check it with BinderPay. */
	async notified(reference: {
		linkId: string | null;
		orderId: string | null;
	}): Promise<PaymentOrder | null> {
		const orders = this.orders();
		const order =
			(reference.linkId ? orders.byLink(reference.linkId) : null) ??
			(reference.orderId ? orders.get(reference.orderId) : null);
		return order ? await this.sync(order) : null;
	}

	/** One of the buyer's own orders, checked with BinderPay while pending. */
	async orderFor(
		orderId: string,
		userId: string,
	): Promise<PaymentOrder | null> {
		const order = this.orders().get(orderId);
		if (!order || order.userId !== userId) {
			return null;
		}
		return await this.sync(order);
	}

	list(limit?: number): PaymentOrder[] {
		return this.orders().list(limit);
	}

	/**
	 * Keeps asking BinderPay about unsettled orders. The webhook alone isn't
	 * enough: one sent while the server restarts is lost, and a buyer paying in
	 * an e-wallet app often never comes back to the redirect page, so a paid
	 * order would wait forever and the buyer would have paid for nothing.
	 * Started at boot and by every checkout; idempotent.
	 */
	watch(): void {
		this.#timer ??= setInterval(
			() => void this.recheck(),
			this.#recheckEveryMs,
		);
		this.#timer.unref?.();
	}

	/**
	 * One pass over the orders opened in the last two days that BinderPay
	 * hasn't settled. Single-flight; never throws (`sync` logs its failures).
	 */
	recheck(): Promise<void> {
		this.#rechecking ??= this.#recheck().finally(() => {
			this.#rechecking = null;
		});
		return this.#rechecking;
	}

	async #recheck(): Promise<void> {
		try {
			if (this.#config() === null) {
				return;
			}
			const pending = this.orders().pending(this.#now() - RECHECK_FOR_MS);
			await pooledMap(pending, 2, (order) => this.sync(order));
		} catch (error) {
			this.logger.warn("Rechecking unsettled orders failed", {
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}

	dispose(): void {
		clearInterval(this.#timer);
		this.#timer = undefined;
	}

	/** No new passes; resolves once the one running is done. */
	async settle(): Promise<void> {
		this.dispose();
		await this.#rechecking;
	}
}
