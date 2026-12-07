import type { Database } from "bun:sqlite";
import { DATABASE } from "#lib/services/index.js";
import { NUVIO_PINNED_ADDONS } from "$app/env/private";
import { getRequestEvent } from "$app/server";

const SETTING = "addons.pinned";

function stored(db: Database | null): readonly string[] | null {
	const raw = db
		?.query<{ value: string }, [string]>(
			"SELECT value FROM settings WHERE key = ?",
		)
		.get(SETTING)?.value;
	if (raw === undefined) {
		return null;
	}
	try {
		const parsed: unknown = JSON.parse(raw);
		return Array.isArray(parsed) &&
			parsed.every((entry) => typeof entry === "string")
			? parsed
			: null;
	} catch {
		return null;
	}
}

/**
 * The instance's default addons: the admin dashboard's list once an admin has
 * saved one, `NUVIO_PINNED_ADDONS` until then. Server-only, read per request
 * (one indexed lookup), and kept apart from the pure helpers in `pinned.ts`.
 */
export function pinnedAddons(db?: Database | null): readonly string[] {
	const source =
		db === undefined
			? getRequestEvent().locals.services.get(DATABASE).tryConnect()
			: db;
	return stored(source) ?? NUVIO_PINNED_ADDONS;
}

export function setPinnedAddons(db: Database, urls: readonly string[]): void {
	db.query(
		"INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
	).run(SETTING, JSON.stringify(urls));
}
