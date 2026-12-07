import * as v from "valibot";
import { fetchManifest } from "#lib/addons/manifest.js";
import { isPinned } from "#lib/addons/pinned.js";
import { pinnedAddons, setPinnedAddons } from "#lib/addons/pinned-config.js";
import { invalidateAllRegistries } from "#lib/addons/server.js";
import { addonUrl } from "#lib/forms/schemas.js";
import { m } from "#lib/i18n/index.js";
import { requireAdmin } from "#lib/server/guards.js";
import { pinnedFetch } from "#lib/server/safe-fetch.js";
import { CACHE, DATABASE } from "#lib/services/index.js";
import { command } from "$app/server";

type Outcome = { ok: true } | { ok: false; message: string };

function adminDatabase() {
	const { event } = requireAdmin();
	return { event, db: event.locals.services.get(DATABASE).connect() };
}

function save(db: ReturnType<typeof adminDatabase>["db"], urls: string[]) {
	setPinnedAddons(db, urls);
	// Every account's addons change at once.
	invalidateAllRegistries();
}

/** Only a URL that answers with a manifest goes on the list. */
export const addDefaultAddon = command(
	v.object({ url: addonUrl }),
	async ({ url }): Promise<Outcome> => {
		const { event, db } = adminDatabase();
		const current = [...pinnedAddons(db)];
		if (isPinned(url, current)) {
			return { ok: false, message: m.admin_addons_exists() };
		}
		try {
			await fetchManifest(url, pinnedFetch, {
				force: true,
				cache: event.locals.services.get(CACHE),
			});
		} catch {
			return { ok: false, message: m.settings_addons_preview_unreachable() };
		}
		save(db, [...current, url]);
		return { ok: true };
	},
);

export const removeDefaultAddon = command(
	v.object({ url: v.pipe(v.string(), v.maxLength(4096)) }),
	({ url }) => {
		const { db } = adminDatabase();
		save(
			db,
			pinnedAddons(db).filter((entry) => entry !== url),
		);
	},
);

export const moveDefaultAddon = command(
	v.object({
		url: v.pipe(v.string(), v.maxLength(4096)),
		offset: v.picklist([-1, 1]),
	}),
	({ url, offset }) => {
		const { db } = adminDatabase();
		const list = [...pinnedAddons(db)];
		const from = list.indexOf(url);
		const to = from + offset;
		if (from === -1 || to < 0 || to >= list.length) {
			return;
		}
		[list[from], list[to]] = [list[to] as string, list[from] as string];
		save(db, list);
	},
);
