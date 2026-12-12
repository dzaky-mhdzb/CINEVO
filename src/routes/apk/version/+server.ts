import { error, json } from "@sveltejs/kit";
import { m } from "#lib/i18n/index.js";
import { apkVersion } from "#lib/server/android-apk.js";
import { NUVIO_DATA_DIR } from "$app/env/private";
import type { RequestHandler } from "./$types";

/** The published APK's version: the Android app asks on launch to offer an update. */
export const GET: RequestHandler = async () => {
	const version = await apkVersion(NUVIO_DATA_DIR);
	if (!version) {
		error(404, m.apk_unavailable());
	}
	return json(version, { headers: { "cache-control": "no-cache" } });
};
