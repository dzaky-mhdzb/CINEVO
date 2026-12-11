import { describe, expect, it } from "vitest";
import {
	DeviceLinks,
	deviceKindOf,
	formatCode,
	LINK_TTL_MS,
	normalizeCode,
} from "./links.ts";

function setup() {
	let now = 1_000_000;
	const links = new DeviceLinks<{ userId: string }>(() => now);
	return {
		links,
		later(ms: number) {
			now += ms;
		},
	};
}

describe("DeviceLinks", () => {
	it("hands out a readable code and a secret", () => {
		const { links } = setup();
		const link = links.start("tv");
		expect(link?.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
		expect(link?.secret.length).toBeGreaterThanOrEqual(43);
		expect(links.find(link?.code ?? "")).toEqual({
			code: link?.code,
			device: "tv",
			expiresAt: 1_000_000 + LINK_TTL_MS,
		});
	});

	it("stays pending until a phone approves it, then signs in once", () => {
		const { links } = setup();
		const link = links.start("tv");
		if (!link) {
			throw new Error("no link");
		}
		expect(links.claim(link.secret)).toEqual({ state: "pending" });
		expect(
			links.approve(formatCode(link.code).toLowerCase(), { userId: "u1" }),
		).toBe(true);
		expect(links.claim(link.secret)).toEqual({
			state: "approved",
			grant: { userId: "u1" },
		});
		expect(links.claim(link.secret)).toEqual({ state: "expired" });
	});

	it("never approves a link twice, nor finds an approved one", () => {
		const { links } = setup();
		const link = links.start("computer");
		if (!link) {
			throw new Error("no link");
		}
		expect(links.approve(link.code, { userId: "u1" })).toBe(true);
		expect(links.approve(link.code, { userId: "u2" })).toBe(false);
		expect(links.find(link.code)).toBeNull();
		expect(links.claim(link.secret)).toEqual({
			state: "approved",
			grant: { userId: "u1" },
		});
	});

	it("lets a code run out", () => {
		const { links, later } = setup();
		const link = links.start("tv");
		if (!link) {
			throw new Error("no link");
		}
		later(LINK_TTL_MS);
		expect(links.find(link.code)).toBeNull();
		expect(links.approve(link.code, { userId: "u1" })).toBe(false);
		expect(links.claim(link.secret)).toEqual({ state: "expired" });
	});

	it("forgets a denied link", () => {
		const { links } = setup();
		const link = links.start("tv");
		if (!link) {
			throw new Error("no link");
		}
		links.deny(link.code);
		expect(links.claim(link.secret)).toEqual({ state: "expired" });
	});

	it("refuses unknown codes and secrets", () => {
		const { links } = setup();
		links.start("tv");
		expect(links.find("AAAA-AAAA")).toBeNull();
		expect(links.approve("", { userId: "u1" })).toBe(false);
		expect(links.claim("nope")).toEqual({ state: "expired" });
	});
});

describe("normalizeCode", () => {
	it("drops separators, spaces and letters a code never has", () => {
		expect(normalizeCode(" abcd-efgh ")).toBe("ABCDEFGH");
		expect(normalizeCode("ab0d o1lx")).toBe("ABDX");
	});
});

describe("deviceKindOf", () => {
	it("tells a TV from a computer", () => {
		expect(
			deviceKindOf(
				"Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 Chrome/76.0 TV Safari/537.36",
			),
		).toBe("tv");
		expect(
			deviceKindOf(
				"Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 Chrome/79.0 Safari/537.36",
			),
		).toBe("tv");
		expect(
			deviceKindOf(
				"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
			),
		).toBe("computer");
		expect(
			deviceKindOf(
				"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
			),
		).toBe("other");
	});
});
