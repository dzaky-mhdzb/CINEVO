import { beforeEach, describe, expect, it } from "vitest";
import { DAY_MS } from "./accounts.ts";
import { testBackend } from "./test-backend.ts";

let setup: ReturnType<typeof testBackend>;

beforeEach(() => {
	setup = testBackend();
});

async function account(email: string) {
	const client = setup.client();
	await client.signUp({ email, password: "correct horse" });
	return client.session?.user.id as string;
}

describe("BackendPayments", () => {
	it("adds the days once, from the current end", async () => {
		const id = await account("buyer@example.com");
		const end = setup.backend.user(id)?.expiresAt as number;
		const order = setup.backend.payments.create({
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
		const order = setup.backend.payments.create({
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
		const order = setup.backend.payments.create({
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

	it("finds an order by its link and lists newest first", async () => {
		const id = await account("list@example.com");
		const first = setup.backend.payments.create({
			userId: id,
			email: "list@example.com",
			packageId: "1d",
			days: 1,
			amount: 2000,
		});
		setup.clock.at += 1000;
		const second = setup.backend.payments.create({
			userId: id,
			email: "list@example.com",
			packageId: "7d",
			days: 7,
			amount: 14_000,
		});
		setup.backend.payments.attachLink(first.orderId, "PL-1");
		expect(setup.backend.payments.byLink("PL-1")?.orderId).toBe(first.orderId);
		expect(setup.backend.payments.list().map((order) => order.orderId)).toEqual(
			[second.orderId, first.orderId],
		);
	});
});
