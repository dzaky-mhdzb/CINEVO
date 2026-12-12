import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import * as v from "valibot";

/**
 * Google sign-in, as OpenID Connect's authorization code flow with PKCE. The
 * ID token comes straight from Google's token endpoint over TLS, in exchange
 * for the client secret, so its signature needs no check of its own (OIDC
 * Core 3.1.3.7): its issuer, audience, expiry and nonce still do.
 */

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const TOKEN_TIMEOUT_MS = 10_000;
export const GOOGLE_FLOW_COOKIE = "cinevo_google_flow";
/** How long the browser has to come back from Google. */
export const GOOGLE_FLOW_SECONDS = 10 * 60;

export interface GoogleClient {
	clientId: string;
	clientSecret: string;
	/** `<origin>/auth/google/callback`, as registered on the client. */
	redirectUri: string;
}

/** What the browser carries to Google and back, in a short-lived cookie. */
export interface GoogleFlow {
	state: string;
	nonce: string;
	verifier: string;
	redirectTo: string;
	/**
	 * Set when the Android app started this in the phone's browser: the
	 * challenge for the verifier its WebView keeps. The sign-in then goes back
	 * to the app instead of signing the browser in (see `AppHandoffs`).
	 */
	app?: string;
}

const flowSchema = v.object({
	state: v.pipe(v.string(), v.nonEmpty(), v.maxLength(128)),
	nonce: v.pipe(v.string(), v.nonEmpty(), v.maxLength(128)),
	verifier: v.pipe(v.string(), v.nonEmpty(), v.maxLength(128)),
	redirectTo: v.pipe(v.string(), v.maxLength(2048)),
	app: v.optional(v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/))),
});

const tokenSchema = v.object({ id_token: v.pipe(v.string(), v.nonEmpty()) });

const claimsSchema = v.object({
	iss: v.string(),
	aud: v.union([v.string(), v.array(v.string())]),
	exp: v.number(),
	sub: v.pipe(v.string(), v.nonEmpty(), v.maxLength(255)),
	email: v.optional(v.pipe(v.string(), v.maxLength(254))),
	email_verified: v.optional(v.union([v.boolean(), v.string()])),
	nonce: v.optional(v.string()),
});

function token(): string {
	return randomBytes(32).toString("base64url");
}

export function newGoogleFlow(redirectTo: string, app?: string): GoogleFlow {
	const flow: GoogleFlow = {
		state: token(),
		nonce: token(),
		verifier: token(),
		redirectTo,
	};
	if (app) {
		flow.app = app;
	}
	return flow;
}

export function encodeFlow(flow: GoogleFlow): string {
	return Buffer.from(JSON.stringify(flow)).toString("base64url");
}

export function decodeFlow(value: string | undefined): GoogleFlow | null {
	if (!value) {
		return null;
	}
	try {
		const parsed = v.safeParse(
			flowSchema,
			JSON.parse(Buffer.from(value, "base64url").toString("utf8")),
		);
		return parsed.success ? parsed.output : null;
	} catch {
		return null;
	}
}

export function sameValue(a: string, b: string): boolean {
	const left = Buffer.from(a);
	const right = Buffer.from(b);
	return left.length === right.length && timingSafeEqual(left, right);
}

/** Where the sign-in button sends the browser. */
export function authorizeUrl(client: GoogleClient, flow: GoogleFlow): string {
	const url = new URL(AUTHORIZE_URL);
	url.search = new URLSearchParams({
		client_id: client.clientId,
		redirect_uri: client.redirectUri,
		response_type: "code",
		scope: "openid email",
		state: flow.state,
		nonce: flow.nonce,
		code_challenge: createHash("sha256")
			.update(flow.verifier)
			.digest("base64url"),
		code_challenge_method: "S256",
		prompt: "select_account",
	}).toString();
	return url.toString();
}

/** The ID token for the code Google sent back; null when Google turns it down. */
export async function exchangeCode(
	client: GoogleClient,
	code: string,
	verifier: string,
	fetcher: typeof fetch = fetch,
): Promise<string | null> {
	const response = await fetcher(TOKEN_URL, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			code,
			client_id: client.clientId,
			client_secret: client.clientSecret,
			redirect_uri: client.redirectUri,
			grant_type: "authorization_code",
			code_verifier: verifier,
		}),
		signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
	});
	if (!response.ok) {
		return null;
	}
	const parsed = v.safeParse(tokenSchema, await response.json());
	return parsed.success ? parsed.output.id_token : null;
}

/** The account the ID token names, when it is for this client and its address is verified. */
export function verifiedIdentity(
	idToken: string,
	expected: { clientId: string; nonce: string; now: number },
): { subject: string; email: string } | null {
	const payload = idToken.split(".")[1];
	if (!payload) {
		return null;
	}
	let claims: v.InferOutput<typeof claimsSchema>;
	try {
		const parsed = v.safeParse(
			claimsSchema,
			JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
		);
		if (!parsed.success) {
			return null;
		}
		claims = parsed.output;
	} catch {
		return null;
	}
	const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
	const verified =
		claims.email_verified === true || claims.email_verified === "true";
	if (
		!(
			ISSUERS.has(claims.iss) &&
			audiences.includes(expected.clientId) &&
			claims.exp * 1000 > expected.now &&
			claims.nonce !== undefined &&
			sameValue(claims.nonce, expected.nonce) &&
			verified &&
			claims.email
		)
	) {
		return null;
	}
	return { subject: claims.sub, email: claims.email };
}
