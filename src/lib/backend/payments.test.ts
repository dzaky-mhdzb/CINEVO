import { beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "./accounts.ts";
import type { PaymentOrder } from "./payments.ts";
import { testBackend } from "./test-backend.ts";

let setup: ReturnType<typeof testBackend>;

beforeEach(() => {
	setup = testBackend();
});

/** An order that must be placed. */
function place(
	order: Parameters<typeof setup.backend.payments.create>[0],
): PaymentOrder {
	const placed = setup.backend.payments.create(order);
	if (!placed) {
		throw new Error("order refused");
	}
	return placed;
}

async function account(email: string) {
	const client = setup.client();
	await client.signUp({ email, password: "correct horse" });
	return client.session?.user.id as string;
}

describe("BackendPayments", () => {
	it("adds the days once, from the current end", async () => {
		const id = await account("buyer@example.com");
		const end = setup.backend.user(id)?.expiresAt as number;
		const order = place({
			userId: id,
			email: "buyer@example.com",
			packageId: "30d",
			days: 30,
			amount: 45_000,
		});
		expect(order).toMatchObject({ status: "pending", amount: 45_000 });
		expect(order.orderId).toMatch(/^CNV-[0-9A-Z]+-[0-9A-Z]{4}$/);

		expect(setup.backend.payments.markPaid(order.orderId, 45_000)).toEqual({
			ok: true,
			expiresAt: end + 30 * DAY_MS,
		});
		expect(setup.backend.payments.markPaid(order.orderId, 45_000)).toEqual({
			ok: false,
			reason: "settled",
		});
		expect(setup.backend.user(id)?.expiresAt).toBe(end + 30 * DAY_MS);
	});

	it("starts from now once the period has run out", async () => {
		const id = await account("late@example.com");
		setup.clock.at += 10 * DAY_MS;
		const order = place({
			userId: id,
			email: "late@example.com",
			packageId: "1d",
			days: 1,
			amount: 2000,
		});
		setup.backend.payments.markPaid(order.orderId, 2000);
		expect(setup.backend.user(id)?.expiresAt).toBe(setup.clock.at + DAY_MS);
	});

	it("refuses an underpayment and never reopens a closed order", async () => {
		const id = await account("short@example.com");
		const end = setup.backend.user(id)?.expiresAt;
		const order = place({
			userId: id,
			email: "short@example.com",
			packageId: "7d",
			days: 7,
			amount: 14_000,
		});
		expect(setup.backend.payments.markPaid(order.orderId, 13_999)).toEqual({
			ok: false,
			reason: "amount",
		});
		expect(setup.backend.payments.close(order.orderId, "expired")).toBe(true);
		expect(setup.backend.payments.markPaid(order.orderId, 14_000)).toEqual({
			ok: false,
			reason: "settled",
		});
		expect(setup.backend.user(id)?.expiresAt).toBe(end);
		expect(setup.backend.payments.markPaid("CNV-NOPE", 1)).toEqual({
			ok: false,
			reason: "unknown",
		});
	});

	it("finds an order by its QRIS contract and lists newest first", async () => {
		const id = await account("list@example.com");
		const first = place({
			userId: id,
			email: "list@example.com",
			packageId: "1d",
			days: 1,
			amount: 2000,
		});
		setup.clock.at += 1000;
		const second = place({
			userId: id,
			email: "list@example.com",
			packageId: "7d",
			days: 7,
			amount: 14_000,
		});
		setup.backend.payments.attachQris(first.orderId, {
			contractId: "ci-1",
			qrContent: "000201QR",
			expiresAt: setup.clock.at + 60_000,
			amount: 2014,
		});
		expect(setup.backend.payments.byLink("ci-1")).toMatchObject({
			orderId: first.orderId,
			qr: {
				content: "000201QR",
				expiresAt: setup.clock.at + 60_000,
				amount: 2014,
			},
		});
		expect(setup.backend.payments.get(second.orderId)?.qr).toBeNull();
		// The open code for that package, while it is still payable.
		expect(
			setup.backend.payments.openQris(id, "1d", null, setup.clock.at)?.orderId,
		).toBe(first.orderId);
		expect(
			setup.backend.payments.openQris(id, "1d", null, setup.clock.at + 60_000),
		).toBeNull();
		expect(
			setup.backend.payments.openQris(id, "7d", null, setup.clock.at),
		).toBeNull();
		expect(setup.backend.payments.list().map((order) => order.orderId)).toEqual(
			[second.orderId, first.orderId],
		);
	});

	describe("with a discount code", () => {
		const order = (userId: string, email: string, voucherCode: string) => ({
			userId,
			email,
			packageId: "30d",
			days: 30,
			amount: 36_000,
			voucherCode,
		});
		const holder = (code: string) =>
			setup.backend.vouchers.list().find((voucher) => voucher.code === code)
				?.redeemedEmail ?? null;

		it("holds the code for the buyer and keeps it once paid", async () => {
			const id = await account("buyer@example.com");
			const other = await account("other@example.com");
			const [code] = setup.backend.vouchers.generate(
				1,
				{ percent: 20 },
				"admin",
			) as [string];
			expect(
				setup.backend.payments.discountFor(id, code.toLowerCase()),
			).toEqual({ ok: true, code, percent: 20 });
			const placed = place(order(id, "buyer@example.com", code));
			expect(placed.voucherCode).toBe(code);
			expect(holder(code)).toBe("buyer@example.com");
			// Someone else can't take it while the checkout is open.
			expect(setup.backend.payments.discountFor(other, code)).toEqual({
				ok: false,
				reason: "full",
			});
			expect(
				setup.backend.payments.create(order(other, "other@example.com", code)),
			).toBeNull();

			setup.backend.payments.markPaid(placed.orderId, 36_000);
			// Paid: used up, by the buyer too.
			expect(setup.backend.payments.discountFor(id, code)).toEqual({
				ok: false,
				reason: "used",
			});
			expect(holder(code)).toBe("buyer@example.com");
		});

		it("gives the code back once no checkout holds it", async () => {
			const id = await account("buyer@example.com");
			const [code] = setup.backend.vouchers.generate(
				1,
				{ percent: 50 },
				"admin",
			) as [string];
			// The buyer went back and opened a second checkout with it.
			const first = place(order(id, "buyer@example.com", code));
			const second = place(order(id, "buyer@example.com", code));
			setup.backend.payments.close(first.orderId, "cancelled");
			expect(holder(code)).toBe("buyer@example.com");
			setup.backend.payments.close(second.orderId, "expired");
			expect(holder(code)).toBeNull();
			const other = await account("other@example.com");
			expect(setup.backend.payments.discountFor(other, code)).toMatchObject({
				ok: true,
			});
		});

		it("serves several buyers up to its limit, and gives a slot back unpaid", async () => {
			const first = await account("first@example.com");
			const second = await account("second@example.com");
			const third = await account("third@example.com");
			const [code] = setup.backend.vouchers.generate(
				1,
				{ percent: 10 },
				"admin",
				{ maxUses: 2, expiresAt: null },
			) as [string];
			const held = place(order(first, "first@example.com", code));
			place(order(second, "second@example.com", code));
			expect(setup.backend.payments.discountFor(third, code)).toEqual({
				ok: false,
				reason: "full",
			});
			expect(
				setup.backend.payments.create(order(third, "third@example.com", code)),
			).toBeNull();
			setup.backend.payments.close(held.orderId, "expired");
			expect(setup.backend.payments.discountFor(third, code)).toMatchObject({
				ok: true,
			});
		});

		it("refuses an expired discount code, even to the buyer holding it", async () => {
			const id = await account("buyer@example.com");
			const [code] = setup.backend.vouchers.generate(
				1,
				{ percent: 10 },
				"admin",
				{ maxUses: 5, expiresAt: setup.clock.at + 1000 },
			) as [string];
			place(order(id, "buyer@example.com", code));
			setup.clock.at += 1000;
			expect(setup.backend.payments.discountFor(id, code)).toEqual({
				ok: false,
				reason: "expired",
			});
			expect(
				setup.backend.payments.create(order(id, "buyer@example.com", code)),
			).toBeNull();
		});

		it("keeps days codes and discount codes apart", async () => {
			const id = await account("buyer@example.com");
			const [days] = setup.backend.vouchers.generate(1, 7, "admin") as [string];
			const [discount] = setup.backend.vouchers.generate(
				1,
				{ percent: 10 },
				"admin",
			) as [string];
			expect(setup.backend.payments.discountFor(id, days)).toEqual({
				ok: false,
				reason: "days",
			});
			expect(setup.backend.vouchers.redeem(id, discount)).toEqual({
				ok: false,
				reason: "discount",
			});
			expect(setup.backend.payments.discountFor(id, "ABCD-EFGH-JKMN")).toEqual({
				ok: false,
				reason: "invalid",
			});
		});
	});
});
