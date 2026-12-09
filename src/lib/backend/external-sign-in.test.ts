import { beforeEach, describe, expect, it } from "vitest";
import { addToAllowlist, setLocked } from "#lib/admin/admin-data.js";
import { DAY_MS } from "./accounts.ts";
import { ADMIN_EMAIL, testBackend } from "./test-backend.ts";

let setup: ReturnType<typeof testBackend>;

beforeEach(() => {
	setup = testBackend();
});

const PASSWORD = "correct horse";

function google(email: string, subject = `sub-${email}`) {
	return setup.backend.externalSignIn({ provider: "google", subject, email });
}

function passwordGrant(email: string, password = PASSWORD) {
	return setup.request("auth/v1/token?grant_type=password", {
		method: "POST",
		headers: {
			apikey: setup.backend.publishableKey(),
			"content-type": "application/json",
		},
		body: JSON.stringify({ email, password }),
	});
}

function bearer(token: string, method: string, body: unknown) {
	return setup.request("auth/v1/user", {
		method,
		headers: {
			apikey: setup.backend.publishableKey(),
			authorization: `Bearer ${token}`,
			"content-type": "application/json",
		},
		body: JSON.stringify(body),
	});
}

describe("externalSignIn", () => {
	it("signs up a new address with no password and the sign-up trial", () => {
		setup.backend.setTrialDays(3);
		const outcome = google("New@Example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		const { user, access_token } = outcome.session;
		expect(user.email).toBe("new@example.com");
		expect(user.email_confirmed_at).not.toBeNull();
		expect(access_token).toBeTruthy();
		expect(setup.backend.hasPassword(user.id)).toBe(false);
		expect(setup.backend.user(user.id)?.expiresAt).toBe(
			setup.clock.at + 3 * DAY_MS,
		);
	});

	it("signs the same Google account into the same account every time", () => {
		const first = google("same@example.com", "google-1");
		const second = google("same@example.com", "google-1");
		expect(first.ok && second.ok).toBe(true);
		if (first.ok && second.ok) {
			expect(second.session.user.id).toBe(first.session.user.id);
		}
	});

	it("follows the link after the account's email changes", async () => {
		const first = google("before@example.com", "google-2");
		if (!first.ok) {
			throw new Error(first.reason);
		}
		await setup.backend.updateUser(first.session.user.id, {
			email: "after@example.com",
		});
		const again = google("before@example.com", "google-2");
		expect(again.ok && again.session.user.id).toBe(first.session.user.id);
	});

	it("links an existing password account with the same address, keeping its password", async () => {
		await setup
			.client()
			.signUp({ email: "mine@example.com", password: PASSWORD });
		const outcome = google("mine@example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		expect(setup.backend.users()).toHaveLength(1);
		expect(setup.backend.hasPassword(outcome.session.user.id)).toBe(true);
		expect((await passwordGrant("mine@example.com")).status).toBe(200);
	});

	it("refuses an admin's address", () => {
		expect(google(ADMIN_EMAIL)).toEqual({ ok: false, reason: "admin" });
		expect(setup.backend.users()).toHaveLength(0);
	});

	it("keeps a locked instance invite-only", () => {
		setLocked(setup.db, true);
		expect(google("stranger@example.com")).toEqual({
			ok: false,
			reason: "denied",
		});
		expect(setup.backend.users()).toHaveLength(0);
		addToAllowlist(setup.db, "invited@example.com", ADMIN_EMAIL);
		expect(google("invited@example.com").ok).toBe(true);
	});

	it("refuses a suspended account", async () => {
		const first = google("bad@example.com");
		if (!first.ok) {
			throw new Error(first.reason);
		}
		await setup.backend.updateUser(first.session.user.id, { suspended: true });
		expect(google("bad@example.com")).toEqual({
			ok: false,
			reason: "suspended",
		});
	});
});

describe("an account with no password", () => {
	it("matches no password, not even an empty one", async () => {
		google("nopass@example.com");
		expect((await passwordGrant("nopass@example.com")).status).toBe(400);
		expect((await passwordGrant("nopass@example.com", "")).status).toBe(400);
	});

	it("sets a first password, then signs in with it", async () => {
		const outcome = google("later@example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		const response = await bearer(outcome.session.access_token, "PUT", {
			password: PASSWORD,
		});
		expect(response.status).toBe(200);
		expect(setup.backend.hasPassword(outcome.session.user.id)).toBe(true);
		expect((await passwordGrant("later@example.com")).status).toBe(200);
	});

	it("can't be deleted without a password", async () => {
		const outcome = google("keep@example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		const response = await bearer(outcome.session.access_token, "DELETE", {
			password: "",
		});
		expect(response.status).toBe(400);
		expect(setup.backend.users()).toHaveLength(1);
	});
});
