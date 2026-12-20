import { beforeEach, describe, expect, it, vi } from "vitest";
import { DAY_MS } from "#lib/backend/accounts.js";
import { testBackend } from "#lib/backend/test-backend.js";
import type { Fetch } from "#lib/payments/binderpay.js";
import { PaymentsService } from "./payments.service.ts";

let setup: ReturnType<typeof testBackend>;
/** What BinderPay answers a status query with: `00` paid, `03` pending, `05` cancelled. */
let qrisCode: string;
let cancelRefused: boolean;
let fetchFn: ReturnType<typeof vi.fn<Fetch>>;
let payments: PaymentsService;

const QR = "00020101021226670016COM.NOBUBANK.WWW";
const title = (days: number) => `CINEVO · ${days}`;

/** What the last generate call asked for. */
function generatedWith(): Record<string, unknown> {
	const call = fetchFn.mock.calls.findLast(([url]) =>
		String(url).endsWith("/qr-mpm-generate"),
	);
	return JSON.parse(call?.[1]?.body as string);
}

beforeEach(() => {
	setup = testBackend();
	qrisCode = "03";
	cancelRefused = false;
	let generated = 0;
	fetchFn = vi.fn<Fetch>(async (url, init) => {
		const body = JSON.parse(init.body as string);
		if (String(url).endsWith("/qr-mpm-generate")) {
			generated += 1;
			return new Response(
				JSON.stringify({
					responseCode: "2004700",
					qrContent: `${QR}${generated}`,
					amount: { value: `${body.amount.value}`, currency: "IDR" },
					additionalInfo: {
						contractId: `ci-${generated}`,
						expiredAt: body.validityPeriod,
					},
				}),
			);
		}
		if (String(url).endsWith("/qr-mpm-cancel")) {
			return new Response(
				JSON.stringify({ responseCode: cancelRefused ? "4047701" : "2007700" }),
				{ status: cancelRefused ? 404 : 200 },
			);
		}
		expect(String(url)).toContain("/v1.0/qr/qr-mpm-query");
		return new Response(
			JSON.stringify({
				responseCode: "2005100",
				latestTransactionStatus: qrisCode,
				amount: { value: "14000.00", currency: "IDR" },
			}),
		);
	});
	payments = new PaymentsService({
		database: { connect: () => setup.db },
		secret: "x".repeat(32),
		orders: () => setup.backend.payments,
		logger: { warn: () => undefined, info: () => undefined },
		fetchFn,
		now: () => setup.clock.at,
	});
});

async function buyer() {
	const client = setup.client();
	await client.signUp({
		email: "buyer@example.com",
		password: "correct horse",
	});
	const id = client.session?.user.id as string;
	return { id, end: setup.backend.user(id)?.expiresAt as number };
}

describe("PaymentsService", () => {
	it("sells nothing until BinderPay is set up", async () => {
		const { id } = await buyer();
		expect(payments.enabled()).toBe(false);
		expect(
			await payments.checkout(
				{ userId: id, email: "buyer@example.com" },
				{ packageId: "7d" },
				title,
			),
		).toEqual({ ok: false, reason: "disabled" });
		expect(
			payments.saveGateway({
				partnerId: "BP1",
				production: false,
				privateKey: "nope",
			}),
		).toBe(false);
		expect(
			payments.saveGateway({
				partnerId: "BP1",
				production: false,
				privateKey: "generate",
			}),
		).toBe(true);
		expect(payments.enabled()).toBe(true);
		expect(payments.gatewaySettings().publicKey).toContain("BEGIN PUBLIC KEY");
	});

	it("adds the days once BinderPay itself says paid, however often it is told", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id, end } = await buyer();
		const outcome = await payments.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "7d" },
			title,
		);
		expect(outcome).toMatchObject({
			ok: true,
			qrContent: `${QR}1`,
			amount: 14_000,
			days: 7,
			expiresAt: setup.clock.at + 30 * 60_000,
		});
		const orderId = outcome.ok ? outcome.orderId : "";
		expect(generatedWith()).toMatchObject({
			partnerReferenceNo: orderId,
			amount: { value: "14000.00", currency: "IDR" },
			additionalInfo: { isStatic: false },
		});
		// The dashboard label is ASCII: the `·` in the title is dropped.
		expect(
			(generatedWith().additionalInfo as { description: string }).description,
		).toBe(`CINEVO  7 ${orderId}`);

		// Opening the checkout again shows the same code, no second order.
		expect(
			await payments.checkout(
				{ userId: id, email: "buyer@example.com" },
				{ packageId: "7d" },
				title,
			),
		).toMatchObject({ ok: true, orderId, qrContent: `${QR}1` });
		expect(payments.list()).toHaveLength(1);

		// A webhook claiming payment while BinderPay still says pending changes nothing.
		expect(
			(await payments.notified({ linkId: "ci-1", orderId: null }))?.status,
		).toBe("pending");
		expect(setup.backend.user(id)?.expiresAt).toBe(end);

		qrisCode = "00";
		expect((await payments.notified({ linkId: null, orderId }))?.status).toBe(
			"paid",
		);
		expect(setup.backend.user(id)?.expiresAt).toBe(end + 7 * DAY_MS);
		// The buyer's own check after the webhook adds nothing more.
		expect((await payments.orderFor(orderId, id))?.status).toBe("paid");
		expect(setup.backend.user(id)?.expiresAt).toBe(end + 7 * DAY_MS);
		expect(payments.list()[0]).toMatchObject({
			orderId,
			status: "paid",
			amount: 14_000,
		});
	});

	it("takes a discount code off the charge, and gives it back if unpaid", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id } = await buyer();
		const [code] = setup.backend.vouchers.generate(
			1,
			{ percent: 25 },
			"admin",
		) as [string];
		const [days] = setup.backend.vouchers.generate(1, 7, "admin") as [string];
		expect(payments.quote(id, "7d", null)).toEqual({
			ok: true,
			price: 14_000,
			amount: 14_000,
			voucher: null,
		});
		expect(payments.quote(id, "7d", code)).toEqual({
			ok: true,
			price: 14_000,
			amount: 10_500,
			voucher: { code, percent: 25 },
		});
		expect(payments.quote(id, "7d", days)).toEqual({
			ok: false,
			reason: "voucher_days",
		});
		expect(payments.quote(id, "nope", code)).toEqual({
			ok: false,
			reason: "package",
		});

		const outcome = await payments.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "7d", voucher: code },
			title,
		);
		expect(outcome).toMatchObject({ ok: true });
		expect(generatedWith()).toMatchObject({
			amount: { value: "10500.00" },
		});
		expect(payments.list()[0]).toMatchObject({
			amount: 10_500,
			voucherCode: code,
		});

		qrisCode = "05";
		await payments.notified({ linkId: "ci-1", orderId: null });
		const voucher = setup.backend.vouchers
			.list()
			.find((entry) => entry.code === code);
		expect(voucher?.redeemedAt).toBeNull();
	});

	it("charges the discount price and closes an expired link", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		expect(
			payments.savePackages([
				{ id: "7d", days: 7, price: 14_000, discountPrice: 10_000 },
			]).ok,
		).toBe(true);
		const { id, end } = await buyer();
		const outcome = await payments.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "7d" },
			title,
		);
		expect(generatedWith()).toMatchObject({ amount: { value: "10000.00" } });
		const orderId = outcome.ok ? outcome.orderId : "";
		// Still payable: left alone.
		expect((await payments.orderFor(orderId, id))?.status).toBe("pending");
		expect(
			fetchFn.mock.calls.some(([url]) =>
				String(url).endsWith("/qr-mpm-cancel"),
			),
		).toBe(false);
		// Past its end, unpaid: withdrawn at BinderPay and closed.
		setup.clock.at += 31 * 60_000;
		expect((await payments.orderFor(orderId, id))?.status).toBe("expired");
		expect(
			fetchFn.mock.calls.some(([url]) =>
				String(url).endsWith("/qr-mpm-cancel"),
			),
		).toBe(true);
		expect(setup.backend.user(id)?.expiresAt).toBe(end);
	});

	it("keeps an expired code open while BinderPay won't cancel it, then gives up", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id } = await buyer();
		const outcome = await payments.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "7d" },
			title,
		);
		const orderId = outcome.ok ? outcome.orderId : "";
		cancelRefused = true;
		setup.clock.at += 31 * 60_000;
		expect((await payments.orderFor(orderId, id))?.status).toBe("pending");
		// A new checkout doesn't show the expired code.
		expect(
			await payments.checkout(
				{ userId: id, email: "buyer@example.com" },
				{ packageId: "7d" },
				title,
			),
		).toMatchObject({ ok: true, qrContent: `${QR}2` });
		setup.clock.at += 15 * 60_000;
		expect((await payments.orderFor(orderId, id))?.status).toBe("expired");
	});

	it("shows an order only to its buyer and ignores webhooks for no order", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id } = await buyer();
		const outcome = await payments.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "1d" },
			title,
		);
		const orderId = outcome.ok ? outcome.orderId : "";
		expect(await payments.orderFor(orderId, "someone-else")).toBeNull();
		expect(
			await payments.notified({ linkId: "ci-404", orderId: "CNV-404" }),
		).toBeNull();
		expect(await payments.notified({ linkId: null, orderId: null })).toBeNull();
	});

	it("settles a paid order no webhook and no return visit told it about", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id, end } = await buyer();
		const outcome = await payments.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "7d" },
			title,
		);
		const orderId = outcome.ok ? outcome.orderId : "";
		// Still unpaid: the recheck asks, and changes nothing.
		await payments.recheck();
		expect(setup.backend.payments.get(orderId)?.status).toBe("pending");
		expect(setup.backend.user(id)?.expiresAt).toBe(end);

		qrisCode = "00";
		await payments.recheck();
		expect(setup.backend.payments.get(orderId)?.status).toBe("paid");
		expect(setup.backend.user(id)?.expiresAt).toBe(end + 7 * DAY_MS);
		// Settled orders aren't asked about again.
		const asked = fetchFn.mock.calls.length;
		await payments.recheck();
		expect(fetchFn.mock.calls.length).toBe(asked);
		payments.dispose();
	});

	it("stops asking about an order two days after its checkout", async () => {
		const later = new PaymentsService({
			database: { connect: () => setup.db },
			secret: "x".repeat(32),
			orders: () => setup.backend.payments,
			logger: { warn: () => undefined, info: () => undefined },
			fetchFn,
			now: () => setup.clock.at + 3 * DAY_MS,
		});
		later.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id } = await buyer();
		await later.checkout(
			{ userId: id, email: "buyer@example.com" },
			{ packageId: "7d" },
			title,
		);
		const asked = fetchFn.mock.calls.length;
		await later.recheck();
		expect(fetchFn.mock.calls.length).toBe(asked);
		await later.settle();
	});

	it("rechecks on its own once watching, and stops when disposed", async () => {
		vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
		try {
			const watched = new PaymentsService({
				database: { connect: () => setup.db },
				secret: "x".repeat(32),
				orders: () => setup.backend.payments,
				logger: { warn: () => undefined, info: () => undefined },
				fetchFn,
				recheckEveryMs: 1000,
			});
			const recheck = vi.spyOn(watched, "recheck");
			watched.watch();
			watched.watch();
			await vi.advanceTimersByTimeAsync(3000);
			expect(recheck).toHaveBeenCalledTimes(3);
			watched.dispose();
			await vi.advanceTimersByTimeAsync(3000);
			expect(recheck).toHaveBeenCalledTimes(3);
		} finally {
			vi.useRealTimers();
		}
	});

	it("refuses a package that isn't on sale", async () => {
		payments.saveGateway({
			partnerId: "BP1",
			production: false,
			privateKey: "generate",
		});
		const { id } = await buyer();
		expect(
			await payments.checkout(
				{ userId: id, email: "buyer@example.com" },
				{ packageId: "999d" },
				title,
			),
		).toEqual({ ok: false, reason: "package" });
		expect(fetchFn).not.toHaveBeenCalled();
	});
});
