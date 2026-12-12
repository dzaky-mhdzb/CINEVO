import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Google sign-in for the Android app. Google won't sign in inside a WebView,
 * so the app sends it to the phone's browser, and the browser hands the
 * sign-in back to the app: a one-time code in a link only the app opens
 * (`cinevo://google?code=…`), which the app's WebView redeems.
 *
 * The code alone is not enough: the WebView that started the sign-in holds a
 * verifier (in a cookie) whose hash went along to Google and back, as in
 * PKCE. Another app that answers the link, or a page that sent someone a
 * crafted sign-in link, gets a code it can't redeem.
 *
 * In memory, process-wide: a restart drops the handoffs in flight, which costs
 * one more tap on "Continue with Google".
 */

interface Entry<Grant> {
	grant: Grant;
	challenge: string;
	expiresAt: number;
}

/** The WebView's cookie holding its verifier, from "Continue with Google" until it is back. */
export const APP_VERIFIER_COOKIE = "cinevo_google_app";
/** Long enough to pick an account in the browser, and come back. */
export const APP_VERIFIER_SECONDS = 15 * 60;
/** A handoff lives this long: the browser opens the app right away. */
export const HANDOFF_TTL_MS = 5 * 60 * 1000;
/** Handoffs kept at once; a flood beyond it is turned away, not stored. */
const MAX_PENDING = 5000;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/** A fresh verifier for the WebView to keep. */
export function newVerifier(): string {
	return randomBytes(32).toString("base64url");
}

/** The S256 challenge for a verifier: what travels through the browser. */
export function challengeOf(verifier: string): string {
	return createHash("sha256").update(verifier).digest("base64url");
}

/** Whether a value is shaped like `challengeOf`'s output. */
export function isChallenge(value: string | null | undefined): value is string {
	return CHALLENGE.test(value ?? "");
}

export class AppHandoffs<Grant> {
	readonly #byCode = new Map<string, Entry<Grant>>();

	constructor(private readonly now: () => number = Date.now) {}

	/** A one-time code for a sign-in the browser finished; null when too many wait. */
	start(grant: Grant, challenge: string): string | null {
		this.#prune();
		if (!isChallenge(challenge) || this.#byCode.size >= MAX_PENDING) {
			return null;
		}
		const code = randomBytes(32).toString("base64url");
		this.#byCode.set(code, {
			grant,
			challenge,
			expiresAt: this.now() + HANDOFF_TTL_MS,
		});
		return code;
	}

	/**
	 * The sign-in a code stands for, when the verifier matches the challenge it
	 * left with. A code is tried once: right or wrong, it is gone after.
	 */
	redeem(code: string, verifier: string): Grant | null {
		const entry = this.#byCode.get(code);
		if (!entry) {
			return null;
		}
		this.#byCode.delete(code);
		if (entry.expiresAt <= this.now()) {
			return null;
		}
		const expected = Buffer.from(entry.challenge);
		const actual = Buffer.from(challengeOf(verifier));
		return expected.length === actual.length &&
			timingSafeEqual(expected, actual)
			? entry.grant
			: null;
	}

	#prune(): void {
		const now = this.now();
		for (const [code, entry] of this.#byCode) {
			if (entry.expiresAt <= now) {
				this.#byCode.delete(code);
			}
		}
	}
}
