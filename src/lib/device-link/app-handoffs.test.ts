import { describe, expect, it } from "vitest";
import {
	AppHandoffs,
	challengeOf,
	HANDOFF_TTL_MS,
	isChallenge,
	newVerifier,
} from "./app-handoffs.ts";

function setup() {
	let now = 1_000_000;
	const handoffs = new AppHandoffs<{ userId: string }>(() => now);
	const verifier = newVerifier();
	return {
		handoffs,
		verifier,
		challenge: challengeOf(verifier),
		later(ms: number) {
			now += ms;
		},
	};
}

describe("challengeOf", () => {
	it("is the base64url SHA-256 of the verifier", () => {
		// RFC 7636, appendix B.
		expect(challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
			"E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
		);
	});

	it("is what isChallenge accepts", () => {
		expect(isChallenge(challengeOf(newVerifier()))).toBe(true);
		expect(isChallenge("short")).toBe(false);
		expect(isChallenge(`${"a".repeat(42)}=`)).toBe(false);
		expect(isChallenge(null)).toBe(false);
	});
});

describe("AppHandoffs", () => {
	it("hands the grant to the verifier that started it, once", () => {
		const { handoffs, verifier, challenge } = setup();
		const code = handoffs.start({ userId: "u1" }, challenge) ?? "";
		expect(code.length).toBeGreaterThanOrEqual(43);
		expect(handoffs.redeem(code, verifier)).toEqual({ userId: "u1" });
		expect(handoffs.redeem(code, verifier)).toBeNull();
	});

	it("refuses another verifier, and burns the code", () => {
		const { handoffs, verifier, challenge } = setup();
		const code = handoffs.start({ userId: "u1" }, challenge) ?? "";
		expect(handoffs.redeem(code, newVerifier())).toBeNull();
		expect(handoffs.redeem(code, verifier)).toBeNull();
	});

	it("forgets a code past its time", () => {
		const { handoffs, verifier, challenge, later } = setup();
		const code = handoffs.start({ userId: "u1" }, challenge) ?? "";
		later(HANDOFF_TTL_MS);
		expect(handoffs.redeem(code, verifier)).toBeNull();
	});

	it("knows nothing of a code it never gave", () => {
		const { handoffs, verifier } = setup();
		expect(handoffs.redeem("made-up", verifier)).toBeNull();
	});

	it("won't start from something that isn't a challenge", () => {
		const { handoffs } = setup();
		expect(handoffs.start({ userId: "u1" }, "not-a-challenge")).toBeNull();
	});
});
