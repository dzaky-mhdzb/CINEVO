import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	authorizeUrl,
	decodeFlow,
	encodeFlow,
	exchangeCode,
	type GoogleClient,
	newGoogleFlow,
	verifiedIdentity,
} from "./google-oauth.ts";

const CLIENT: GoogleClient = {
	clientId: "client-1.apps.googleusercontent.com",
	clientSecret: "shh",
	redirectUri: "https://cinevo.example/auth/google/callback",
};
const NOW = Date.parse("2026-12-09T12:00:00Z");
const NONCE = "the-nonce";

function idToken(claims: Record<string, unknown>): string {
	const part = (value: unknown) =>
		Buffer.from(JSON.stringify(value)).toString("base64url");
	return `${part({ alg: "RS256" })}.${part({
		iss: "https://accounts.google.com",
		aud: CLIENT.clientId,
		exp: NOW / 1000 + 600,
		sub: "1234567890",
		email: "viewer@gmail.com",
		email_verified: true,
		nonce: NONCE,
		...claims,
	})}.signature`;
}

const expected = { clientId: CLIENT.clientId, nonce: NONCE, now: NOW };

describe("verifiedIdentity", () => {
	it("reads the subject and the verified address", () => {
		expect(verifiedIdentity(idToken({}), expected)).toEqual({
			subject: "1234567890",
			email: "viewer@gmail.com",
		});
	});

	it.each([
		["another client's token", { aud: "someone-else" }],
		["another issuer", { iss: "https://evil.example" }],
		["an expired token", { exp: NOW / 1000 - 1 }],
		["another nonce", { nonce: "replayed" }],
		["no nonce", { nonce: undefined }],
		["an unverified address", { email_verified: false }],
		["no address", { email: undefined }],
	])("refuses %s", (_, claims) => {
		expect(verifiedIdentity(idToken(claims), expected)).toBeNull();
	});

	it("refuses what isn't a token", () => {
		expect(verifiedIdentity("garbage", expected)).toBeNull();
		expect(verifiedIdentity("a.%%%.c", expected)).toBeNull();
	});
});

describe("the round trip", () => {
	it("survives the cookie, and nothing else does", () => {
		const flow = newGoogleFlow("/library");
		expect(decodeFlow(encodeFlow(flow))).toEqual(flow);
		expect(decodeFlow(undefined)).toBeNull();
		expect(decodeFlow("not-base64-json")).toBeNull();
	});

	it("carries the Android app's challenge, and only one shaped like it", () => {
		const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
		const flow = newGoogleFlow("/", challenge);
		expect(decodeFlow(encodeFlow(flow))?.app).toBe(challenge);
		expect(newGoogleFlow("/").app).toBeUndefined();
		const forged = Buffer.from(
			JSON.stringify({ ...flow, app: "../../not-a-challenge" }),
		).toString("base64url");
		expect(decodeFlow(forged)).toBeNull();
	});

	it("asks Google for the address with PKCE", () => {
		const flow = newGoogleFlow("/");
		const url = new URL(authorizeUrl(CLIENT, flow));
		expect(url.origin).toBe("https://accounts.google.com");
		expect(url.searchParams.get("redirect_uri")).toBe(CLIENT.redirectUri);
		expect(url.searchParams.get("state")).toBe(flow.state);
		expect(url.searchParams.get("nonce")).toBe(flow.nonce);
		expect(url.searchParams.get("scope")).toBe("openid email");
		expect(url.searchParams.get("code_challenge")).toBe(
			createHash("sha256").update(flow.verifier).digest("base64url"),
		);
		expect(url.searchParams.has("client_secret")).toBe(false);
	});

	it("trades the code and verifier for the ID token", async () => {
		const sent: { body?: URLSearchParams } = {};
		const fetcher = (async (_url: string, init: RequestInit) => {
			sent.body = init.body as URLSearchParams;
			return Response.json({ id_token: "token", access_token: "x" });
		}) as unknown as typeof fetch;
		expect(await exchangeCode(CLIENT, "code-1", "verifier-1", fetcher)).toBe(
			"token",
		);
		expect(sent.body?.get("code")).toBe("code-1");
		expect(sent.body?.get("code_verifier")).toBe("verifier-1");
		expect(sent.body?.get("client_secret")).toBe("shh");
	});

	it("gets nothing when Google turns the code down", async () => {
		const fetcher = (async () =>
			Response.json(
				{ error: "invalid_grant" },
				{ status: 400 },
			)) as unknown as typeof fetch;
		expect(await exchangeCode(CLIENT, "used", "v", fetcher)).toBeNull();
	});
});
