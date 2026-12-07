import { describe, expect, it } from "vitest";
import { isPinned, withoutPinned, withPinned } from "./pinned.ts";
import type { NuvioAddonRow } from "./registry.ts";

const PINNED = ["https://streams.example/cfg/manifest.json"];

const row = (
	url: string,
	sort_order: number,
	enabled = true,
): NuvioAddonRow => ({
	url,
	name: null,
	enabled,
	sort_order,
});

describe("pinned addons", () => {
	it("matches a manifest URL and its base URL as one addon", () => {
		expect(isPinned("https://streams.example/cfg", PINNED)).toBe(true);
		expect(isPinned("https://streams.example/cfg/manifest.json/", PINNED)).toBe(
			true,
		);
		expect(
			isPinned("https://streams.example/other/manifest.json", PINNED),
		).toBe(false);
	});

	it("puts pinned addons first, enabled, ahead of the profile's own in their order", () => {
		const rows = withPinned(
			[
				row("https://b.example/manifest.json", 2),
				row("https://a.example/manifest.json", 1),
			],
			PINNED,
		);
		expect(
			rows.map((entry) => [entry.url, entry.sort_order, entry.enabled]),
		).toEqual([
			[PINNED[0], 0, true],
			["https://a.example/manifest.json", 1, true],
			["https://b.example/manifest.json", 2, true],
		]);
	});

	it("keeps a pinned addon even when a saved copy of it is disabled", () => {
		const rows = withPinned(
			[row("https://streams.example/cfg", 0, false)],
			PINNED,
		);
		expect(rows).toEqual([
			{ url: PINNED[0], name: null, enabled: true, sort_order: 0 },
		]);
	});

	it("never lets a pinned addon be saved", () => {
		expect(
			withoutPinned(
				[{ url: PINNED[0] }, { url: "https://a.example/manifest.json" }],
				PINNED,
			),
		).toEqual([{ url: "https://a.example/manifest.json" }]);
	});

	it("leaves the rows alone when nothing is pinned", () => {
		const rows = [row("https://a.example/manifest.json", 3)];
		expect(withPinned(rows, [])).toBe(rows);
	});
});
