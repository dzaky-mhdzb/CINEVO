import { describe, expect, it } from "vitest";
import { httpUrlOrNull, imageUrlOrNull, safeRedirectPath } from "./url.ts";

describe("httpUrlOrNull", () => {
	it("passes http and https through unchanged", () => {
		expect(httpUrlOrNull("https://a.example/x?y=1")).toBe(
			"https://a.example/x?y=1",
		);
		expect(httpUrlOrNull("http://a.example")).toBe("http://a.example");
	});

	it("rejects the injection schemes it exists to catch", () => {
		expect(httpUrlOrNull("javascript:alert(1)")).toBeNull();
		expect(httpUrlOrNull("data:text/html,<script>")).toBeNull();
		expect(httpUrlOrNull("vlc://open")).toBeNull();
	});

	it("rejects a value that is not a URL at all", () => {
		expect(httpUrlOrNull("/relative/path")).toBeNull();
		expect(httpUrlOrNull("not a url")).toBeNull();
	});

	it("rejects empty and absent values", () => {
		expect(httpUrlOrNull("")).toBeNull();
		expect(httpUrlOrNull(null)).toBeNull();
		expect(httpUrlOrNull(undefined)).toBeNull();
	});
});

describe("imageUrlOrNull", () => {
	it("keeps a path on this site and an http(s) URL", () => {
		expect(
			imageUrlOrNull("/api/nuvio/storage/v1/object/public/avatars/a.svg"),
		).toBe("/api/nuvio/storage/v1/object/public/avatars/a.svg");
		expect(imageUrlOrNull("https://cdn.example/a.png")).toBe(
			"https://cdn.example/a.png",
		);
	});

	it("refuses another host in disguise and script URLs", () => {
		expect(imageUrlOrNull("//evil.example/a.png")).toBeNull();
		expect(imageUrlOrNull("/\\evil.example/a.png")).toBeNull();
		expect(imageUrlOrNull("/a b.png")).toBeNull();
		expect(imageUrlOrNull("javascript:alert(1)")).toBeNull();
		expect(imageUrlOrNull("data:image/svg+xml,<svg/>")).toBeNull();
		expect(imageUrlOrNull("")).toBeNull();
		expect(imageUrlOrNull(null)).toBeNull();
	});
});

describe("safeRedirectPath", () => {
	const fallback = "/home";

	it("keeps a same-origin path with its query and hash", () => {
		expect(safeRedirectPath("/detail/x?y=1#z", fallback)).toBe(
			"/detail/x?y=1#z",
		);
	});

	it("refuses what browsers turn into a protocol-relative URL", () => {
		expect(safeRedirectPath("/\\evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("/\tevil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("/\t/evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("//evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("/..//evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("/.//evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("/%2e%2e//evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("/a/..//evil.com", fallback)).toBe(fallback);
	});

	it("refuses absolute and non-path values", () => {
		expect(safeRedirectPath("https://evil.com", fallback)).toBe(fallback);
		expect(safeRedirectPath("javascript:alert(1)", fallback)).toBe(fallback);
		expect(safeRedirectPath("detail/x", fallback)).toBe(fallback);
		expect(safeRedirectPath("", fallback)).toBe(fallback);
		expect(safeRedirectPath(null, fallback)).toBe(fallback);
	});
});
