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
		expect(setup.backend.signInMethod(user.id)).toBe("google");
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

	it("links an existing password account with the same address, which then signs in with Google only", async () => {
		await setup
			.client()
			.signUp({ email: "mine@example.com", password: PASSWORD });
		expect((await passwordGrant("mine@example.com")).status).toBe(200);
		const outcome = google("mine@example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		expect(setup.backend.users()).toHaveLength(1);
		expect(setup.backend.signInMethod(outcome.session.user.id)).toBe("google");
		const refused = await passwordGrant("mine@example.com");
		expect(refused.status).toBe(400);
		expect(await refused.json()).toMatchObject({
			error_code: "google_account",
		});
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

describe("an account that signs in with Google", () => {
	it("matches no password, not even an empty one", async () => {
		google("nopass@example.com");
		expect((await passwordGrant("nopass@example.com")).status).toBe(400);
		expect((await passwordGrant("nopass@example.com", "")).status).toBe(400);
	});

	it("can't set a password", async () => {
		const outcome = google("later@example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		const response = await bearer(outcome.session.access_token, "PUT", {
			password: PASSWORD,
		});
		expect(response.status).toBe(400);
		expect(
			await setup.backend.passwordMatches(outcome.session.user.id, PASSWORD),
		).toBe(false);
	});

	it("gets no reset email", async () => {
		setup.makeDefault();
		google("forgot@example.com");
		const response = await setup.request("auth/v1/recover", {
			method: "POST",
			headers: {
				apikey: setup.backend.publishableKey(),
				"content-type": "application/json",
			},
			body: JSON.stringify({ email: "forgot@example.com" }),
		});
		expect(response.status).toBe(200);
		expect(setup.mail.sent).toHaveLength(0);
	});

	it("is deleted with its email as the confirmation", async () => {
		const outcome = google("keep@example.com");
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		const token = outcome.session.access_token;
		expect(
			(await bearer(token, "DELETE", { password: "", email: "other@x.com" }))
				.status,
		).toBe(400);
		expect(setup.backend.users()).toHaveLength(1);
		expect(
			(await bearer(token, "DELETE", { email: "Keep@Example.com" })).status,
		).toBe(204);
		expect(setup.backend.users()).toHaveLength(0);
	});
});

describe("a password account", () => {
	it("checks its own password", async () => {
		await setup
			.client()
			.signUp({ email: "pw@example.com", password: PASSWORD });
		const id = setup.backend.users()[0]?.id as string;
		expect(setup.backend.signInMethod(id)).toBe("password");
		expect(await setup.backend.passwordMatches(id, PASSWORD)).toBe(true);
		expect(await setup.backend.passwordMatches(id, "wrong horse")).toBe(false);
	});
});

describe("deviceSignIn", () => {
	function account(email: string) {
		const outcome = google(email);
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		return outcome.session;
	}

	it("gives the account a second session of its own", () => {
		const first = account("tv@example.com");
		const outcome = setup.backend.deviceSignIn(first.user.id);
		if (!outcome.ok) {
			throw new Error(outcome.reason);
		}
		expect(outcome.session.user.id).toBe(first.user.id);
		expect(outcome.session.refresh_token).not.toBe(first.refresh_token);
	});

	it("refuses an account that is gone, suspended or locked out", async () => {
		expect(setup.backend.deviceSignIn("no-such-user")).toEqual({
			ok: false,
			reason: "denied",
		});
		const user = account("held@example.com").user;
		await setup.backend.updateUser(user.id, { suspended: true });
		expect(setup.backend.deviceSignIn(user.id)).toEqual({
			ok: false,
			reason: "suspended",
		});
		await setup.backend.updateUser(user.id, { suspended: false });
		setLocked(setup.db, true);
		expect(setup.backend.deviceSignIn(user.id)).toEqual({
			ok: false,
			reason: "denied",
		});
	});
});
