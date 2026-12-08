import { beforeEach, describe, expect, it, vi } from "vitest";
import { DAY_MS } from "#lib/backend/accounts.js";
import { testBackend } from "#lib/backend/test-backend.js";
import type { Fetch } from "#lib/payments/binderpay.js";
import { PaymentsService } from "./payments.service.ts";

let setup: ReturnType<typeof testBackend>;
let linkStatus: string;
let fetchFn: ReturnType<typeof vi.fn<Fetch>>;
let payments: PaymentsService;

const urls = {
	redirect: "https://cinevo.my.id/account",
	callback: "https://cinevo.my.id/api/payments/binderpay",
};
const title = (days: number) => `CINEVO · ${days}`;

beforeEach(() => {
	setup = testBackend();
	linkStatus = "pending";
	fetchFn = vi.fn<Fetch>(async (url, init) => {
		if (init?.method === "POST") {
			return new Response(
				JSON.stringify({
					data: {
						link_id: "PL-9",
						payment_url: "https://binderpay.id/pay/PL-9",
					},
				}),
			);
		}
		expect(String(url)).toContain("/v1.0/payment-links/PL-9");
		return new Response(
			JSON.stringify({ data: { status: linkStatus, amount: 14_000 } }),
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
				urls,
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
			urls,
			title,
		);
		expect(outcome).toMatchObject({
			ok: true,
			paymentUrl: "https://binderpay.id/pay/PL-9",
		});
		const orderId = outcome.ok ? outcome.orderId : "";
		const sent = JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string);
		expect(sent).toMatchObject({ amount: 14_000, external_id: orderId });
		expect(sent.redirect_url).toBe(`${urls.redirect}?order=${orderId}`);

		// A webhook claiming payment while BinderPay still says pending changes nothing.
		expect(
			(await payments.notified({ linkId: "PL-9", orderId: null }))?.status,
		).toBe("pending");
		expect(setup.backend.user(id)?.expiresAt).toBe(end);

		linkStatus = "paid";
		expect(
			(await payments.notified({ linkId: "PL-9", orderId: null }))?.status,
		).toBe("paid");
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
			null,
		) as [string];
		const [days] = setup.backend.vouchers.generate(1, 7, "admin", null) as [
			string,
		];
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
			urls,
			title,
		);
		expect(outcome).toMatchObject({ ok: true });
		const sent = JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string);
		expect(sent).toMatchObject({ amount: 10_500 });
		expect(payments.list()[0]).toMatchObject({
			amount: 10_500,
			voucherCode: code,
		});

		linkStatus = "expired";
		await payments.notified({ linkId: "PL-9", orderId: null });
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
			urls,
			title,
		);
		expect(JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string).amount).toBe(
			10_000,
		);
		linkStatus = "expired";
		const orderId = outcome.ok ? outcome.orderId : "";
		expect((await payments.orderFor(orderId, id))?.status).toBe("expired");
		expect(setup.backend.user(id)?.expiresAt).toBe(end);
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
			urls,
			title,
		);
		const orderId = outcome.ok ? outcome.orderId : "";
		expect(await payments.orderFor(orderId, "someone-else")).toBeNull();
		expect(
			await payments.notified({ linkId: "PL-404", orderId: "CNV-404" }),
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
			urls,
			title,
		);
		const orderId = outcome.ok ? outcome.orderId : "";
		// Still unpaid: the recheck asks, and changes nothing.
		await payments.recheck();
		expect(setup.backend.payments.get(orderId)?.status).toBe("pending");
		expect(setup.backend.user(id)?.expiresAt).toBe(end);

		linkStatus = "paid";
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
			urls,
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
				urls,
				title,
			),
		).toEqual({ ok: false, reason: "package" });
		expect(fetchFn).not.toHaveBeenCalled();
	});
});
