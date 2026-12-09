import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { DatabaseService } from "#lib/services/database.service.js";
import { accessOf, DAY_MS, DEFAULT_TRIAL_DAYS } from "./accounts.ts";
import { ADMIN_EMAIL, testBackend } from "./test-backend.ts";
import { migrateVouchers, normalizeVoucherCode } from "./vouchers.ts";

let setup: ReturnType<typeof testBackend>;

beforeEach(() => {
	setup = testBackend();
});

const PASSWORD = "correct horse";

async function signUp(email: string) {
	const client = setup.client();
	await client.signUp({ email, password: PASSWORD });
	const id = client.session?.user.id as string;
	return { client, id, token: client.session?.access_token as string };
}

function profilesWith(token: string) {
	return setup.request("rest/v1/rpc/sync_pull_profiles", {
		method: "POST",
		headers: {
			apikey: setup.backend.publishableKey(),
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: "{}",
	});
}

function passwordGrant(email: string) {
	return setup.request("auth/v1/token?grant_type=password", {
		method: "POST",
		headers: {
			apikey: setup.backend.publishableKey(),
			"content-type": "application/json",
		},
		body: JSON.stringify({ email, password: PASSWORD }),
	});
}

describe("accessOf", () => {
	const now = 1_000_000;

	it("puts a suspension before the access period", () => {
		expect(accessOf({ suspended_at: 1, expires_at: null }, now)).toBe(
			"suspended",
		);
		expect(accessOf({ suspended_at: 1, expires_at: now - 1 }, now)).toBe(
			"suspended",
		);
	});

	it("ends the period at its last millisecond", () => {
		expect(accessOf({ suspended_at: null, expires_at: now + 1 }, now)).toBe(
			"active",
		);
		expect(accessOf({ suspended_at: null, expires_at: now }, now)).toBe(
			"expired",
		);
		expect(accessOf({ suspended_at: null, expires_at: null }, now)).toBe(
			"active",
		);
	});
});

describe("trial", () => {
	it("starts a self sign-up with no access, waiting for a voucher", async () => {
		expect(DEFAULT_TRIAL_DAYS).toBe(0);
		const { id } = await signUp("fresh@example.com");
		expect(setup.backend.user(id)?.expiresAt).toBe(setup.clock.at);
		expect(setup.backend.accessOf(id)).toBe("expired");
		expect((await passwordGrant("fresh@example.com")).status).toBe(200);
	});

	it("starts a self sign-up on the trial the admin set", async () => {
		setup.backend.setTrialDays(3);
		const { id } = await signUp("trial@example.com");
		expect(setup.backend.user(id)?.expiresAt).toBe(setup.clock.at + 3 * DAY_MS);
		expect(setup.backend.accessOf(id)).toBe("active");
	});
});

describe("free service", () => {
	it("lets a run-out account in while payment isn't required", async () => {
		const { id } = await signUp("free@example.com");
		expect(setup.backend.paymentRequired()).toBe(true);
		expect(setup.backend.accessOf(id)).toBe("expired");

		setup.backend.setPaymentRequired(false);
		expect(setup.backend.paymentRequired()).toBe(false);
		expect(setup.backend.accessOf(id)).toBe("active");
		// The admin still sees where the period stands.
		expect(setup.backend.user(id)?.status).toBe("expired");
		await setup.backend.updateUser(id, { suspended: true });
		expect(setup.backend.accessOf(id)).toBe("suspended");

		await setup.backend.updateUser(id, { suspended: false });
		setup.backend.setPaymentRequired(true);
		expect(setup.backend.accessOf(id)).toBe("expired");
	});
});

describe("suspension", () => {
	it("refuses the live token and the next sign-in, until lifted", async () => {
		const { id, token } = await signUp("held@example.com");
		expect((await profilesWith(token)).status).toBe(200);

		await setup.backend.updateUser(id, { suspended: true });
		expect(setup.backend.accessOf(id)).toBe("suspended");
		expect((await profilesWith(token)).status).toBe(401);
		const refused = await passwordGrant("held@example.com");
		expect(refused.status).toBe(403);
		expect(await refused.json()).toMatchObject({ error_code: "user_banned" });

		await setup.backend.updateUser(id, { suspended: false });
		expect((await passwordGrant("held@example.com")).status).toBe(200);
	});
});

describe("access period", () => {
	it("keeps a run-out account signed in, to redeem a voucher", async () => {
		const { id } = await signUp("timed@example.com");
		setup.clock.at += DEFAULT_TRIAL_DAYS * DAY_MS;
		expect(setup.backend.accessOf(id)).toBe("expired");
		const grant = await passwordGrant("timed@example.com");
		expect(grant.status).toBe(200);
		const { access_token } = (await grant.json()) as { access_token: string };
		expect((await profilesWith(access_token)).status).toBe(200);

		await setup.backend.updateUser(id, {
			expiresAt: setup.clock.at + 30 * DAY_MS,
		});
		expect(setup.backend.accessOf(id)).toBe("active");
	});

	it("lets an admin create an account with no end", async () => {
		expect(
			await setup.backend.createAccount("made@example.com", PASSWORD, null),
		).toBeTruthy();
		const made = setup.backend
			.users()
			.find((user) => user.email === "made@example.com");
		expect(made?.expiresAt).toBeNull();
		expect(made?.status).toBe("active");
	});

	it("refuses a rename onto an address already taken", async () => {
		const { id } = await signUp("first@example.com");
		await signUp("second@example.com");
		expect(
			await setup.backend.updateUser(id, { email: "second@example.com" }),
		).toBe(false);
	});

	it("deletes an account and its sessions", async () => {
		const { id, token } = await signUp("gone@example.com");
		setup.backend.deleteUser(id);
		expect(setup.backend.user(id)).toBeNull();
		expect(setup.backend.accessOf(id)).toBeNull();
		expect((await profilesWith(token)).status).toBe(401);
	});
});

describe("emailed links", () => {
	it("use NUVIO_PUBLIC_URL over the address the default was saved with", async () => {
		const site = testBackend(
			DatabaseService.migrate(new Database(":memory:")),
			"https://cinevo.example",
		);
		site.makeDefault();
		await site
			.client()
			.signUp({ email: "mail@example.com", password: PASSWORD });
		await site.client().requestPasswordRecovery("mail@example.com");
		const token = site.linkToken("mail@example.com") as string;
		expect(site.mail.sent.at(-1)?.text).toContain(
			`https://cinevo.example/auth/reset-password?token=${token}`,
		);
	});
});

describe("vouchers", () => {
	it("reads a code however it was typed", () => {
		expect(normalizeVoucherCode(" abcd efgh-jkmn ")).toBe("ABCD-EFGH-JKMN");
		expect(normalizeVoucherCode("ABCDEFGHJKMN")).toBe("ABCD-EFGH-JKMN");
		// 0, O, 1, I and L are never in a code.
		expect(normalizeVoucherCode("ABCD-EFGH-IJKL")).toBeNull();
		expect(normalizeVoucherCode("ABCD-EFGH")).toBeNull();
	});

	it("extends from the current end, once", async () => {
		const { id } = await signUp("buyer@example.com");
		const end = setup.backend.user(id)?.expiresAt as number;
		const [code] = setup.backend.vouchers.generate(1, 30, "admin");
		expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

		expect(
			setup.backend.vouchers.redeem(id, (code as string).toLowerCase()),
		).toEqual({ ok: true, days: 30, expiresAt: end + 30 * DAY_MS });
		expect(setup.backend.user(id)?.expiresAt).toBe(end + 30 * DAY_MS);
		expect(setup.backend.vouchers.redeem(id, code as string)).toEqual({
			ok: false,
			reason: "used",
		});
		const [used] = setup.backend.vouchers.list();
		expect(used?.redeemedEmail).toBe("buyer@example.com");
		// A used code is the record: it can't be withdrawn.
		expect(setup.backend.vouchers.delete(code as string)).toBe(false);
	});

	it("extends from now once the period has run out", async () => {
		const { id } = await signUp("late@example.com");
		setup.clock.at += 10 * DAY_MS;
		expect(setup.backend.accessOf(id)).toBe("expired");
		const [code] = setup.backend.vouchers.generate(1, 7, "admin", {
			note: "promo",
		});
		setup.backend.vouchers.redeem(id, code as string);
		expect(setup.backend.user(id)?.expiresAt).toBe(setup.clock.at + 7 * DAY_MS);
		expect(setup.backend.accessOf(id)).toBe("active");
	});

	it("leaves an account with no end, and its code, alone", async () => {
		const { id } = await signUp("forever@example.com");
		await setup.backend.updateUser(id, { expiresAt: null });
		const [code] = setup.backend.vouchers.generate(1, 30, "admin");
		expect(setup.backend.vouchers.redeem(id, code as string)).toEqual({
			ok: false,
			reason: "unlimited",
		});
		expect(setup.backend.user(id)?.expiresAt).toBeNull();
		expect(setup.backend.vouchers.delete(code as string)).toBe(true);
	});

	it("serves up to its limit of people, once each", async () => {
		const first = (await signUp("first@example.com")).id;
		const second = (await signUp("second@example.com")).id;
		const third = (await signUp("third@example.com")).id;
		const [code] = setup.backend.vouchers.generate(1, 5, "admin", {
			maxUses: 2,
			expiresAt: null,
		}) as [string];
		expect(setup.backend.vouchers.redeem(first, code)).toMatchObject({
			ok: true,
		});
		expect(setup.backend.vouchers.redeem(first, code)).toEqual({
			ok: false,
			reason: "used",
		});
		expect(setup.backend.vouchers.redeem(second, code)).toMatchObject({
			ok: true,
		});
		expect(setup.backend.vouchers.redeem(third, code)).toEqual({
			ok: false,
			reason: "full",
		});
		const [listed] = setup.backend.vouchers.list();
		expect(listed).toMatchObject({
			maxUses: 2,
			expiresAt: null,
			redeemedEmail: "second@example.com",
		});
		expect(listed?.uses.map((use) => use.email)).toEqual([
			"first@example.com",
			"second@example.com",
		]);
		expect(setup.backend.vouchers.delete(code)).toBe(false);
	});

	it("stops working at its end", async () => {
		const { id } = await signUp("late-code@example.com");
		const [code] = setup.backend.vouchers.generate(1, 5, "admin", {
			maxUses: 10,
			expiresAt: setup.clock.at + DAY_MS,
		}) as [string];
		setup.clock.at += DAY_MS;
		expect(setup.backend.vouchers.redeem(id, code)).toEqual({
			ok: false,
			reason: "expired",
		});
		// Nobody used it: it can still be withdrawn.
		expect(setup.backend.vouchers.delete(code)).toBe(true);
	});

	it("moves an older code's single use into the uses table", async () => {
		const { id } = await signUp("legacy@example.com");
		const [code] = setup.backend.vouchers.generate(1, 5, "admin") as [string];
		// How a release before multi-use kept a redeemed code.
		setup.db
			.query(
				"UPDATE backend_vouchers SET redeemed_by = ?, redeemed_email = ?, redeemed_at = ? WHERE code = ?",
			)
			.run(id, "legacy@example.com", setup.clock.at, code);
		migrateVouchers(setup.db);
		migrateVouchers(setup.db);
		const [listed] = setup.backend.vouchers.list();
		expect(listed?.uses).toEqual([
			{ email: "legacy@example.com", at: setup.clock.at },
		]);
		expect(setup.backend.vouchers.redeem(id, code)).toEqual({
			ok: false,
			reason: "used",
		});
	});

	it("refuses a code nobody made", async () => {
		const { id } = await signUp("guess@example.com");
		expect(setup.backend.vouchers.redeem(id, "ABCD-EFGH-JKMN")).toEqual({
			ok: false,
			reason: "invalid",
		});
		expect(setup.backend.vouchers.generate(3, 1, "admin")).toHaveLength(3);
	});
});

describe("adding days to everyone", () => {
	it("moves every running period, and only those", async () => {
		setup.backend.setTrialDays(5);
		const running = (await signUp("running@example.com")).id;
		const held = (await signUp("held-days@example.com")).id;
		await setup.backend.updateUser(held, { suspended: true });
		const forever = (await signUp("no-end@example.com")).id;
		await setup.backend.updateUser(forever, { expiresAt: null });
		setup.backend.setTrialDays(0);
		const fresh = (await signUp("never@example.com")).id;
		await setup.backend.createAccount(
			ADMIN_EMAIL,
			PASSWORD,
			setup.clock.at + DAY_MS,
		);
		const endOf = (id: string) => setup.backend.user(id)?.expiresAt;
		const runningEnd = endOf(running) as number;
		const heldEnd = endOf(held);
		const freshEnd = endOf(fresh);

		expect(setup.backend.addDaysToActive(7)).toBe(1);

		expect(endOf(running)).toBe(runningEnd + 7 * DAY_MS);
		expect(endOf(held)).toBe(heldEnd);
		expect(endOf(forever)).toBeNull();
		expect(endOf(fresh)).toBe(freshEnd);
		expect(setup.backend.accessOf(fresh)).toBe("expired");
	});
});
