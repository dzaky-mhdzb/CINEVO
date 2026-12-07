import { parseAddonUrl } from "./manifest.ts";
import type { NuvioAddonRow } from "./registry.ts";

/**
 * Pinned addons: installed for every profile by the instance
 * (the admin dashboard's list, `NUVIO_PINNED_ADDONS` until one is saved), always enabled, first in order, and impossible to
 * remove. They are never written to the backend: every read adds them and
 * every write takes them out, so no client request can drop one.
 */

/** Manifest URL and base URL of one addon compare equal. */
function sameAddon(a: string, b: string): boolean {
	return parseAddonUrl(a).baseUrl === parseAddonUrl(b).baseUrl;
}

export function isPinned(url: string, pinned: readonly string[]): boolean {
	return pinned.some((entry) => sameAddon(entry, url));
}

/** The profile's rows with the pinned addons first (a saved copy of one is dropped), renumbered. */
export function withPinned(
	rows: NuvioAddonRow[],
	pinned: readonly string[],
): NuvioAddonRow[] {
	if (pinned.length === 0) {
		return rows;
	}
	const own = rows
		.filter((row) => !isPinned(row.url, pinned))
		.sort((a, b) => a.sort_order - b.sort_order);
	return [
		...pinned.map((url) => ({
			url,
			name: null,
			enabled: true,
			sort_order: 0,
		})),
		...own,
	].map((row, index) => ({ ...row, sort_order: index }));
}

/** What may be saved: everything but the pinned addons. */
export function withoutPinned<T extends { url: string }>(
	rows: T[],
	pinned: readonly string[],
): T[] {
	return rows.filter((row) => !isPinned(row.url, pinned));
}
