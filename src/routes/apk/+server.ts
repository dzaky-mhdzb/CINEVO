import { error } from "@sveltejs/kit";
import { m } from "#lib/i18n/index.js";
import { apkPath, apkVersion } from "#lib/server/android-apk.js";
import { NUVIO_DATA_DIR } from "$app/env/private";
import type { RequestHandler } from "./$types";

/**
 * The Android app, for phones and Android TV. Public and short on purpose:
 * on a TV it is typed into Downloader with a remote (`cinevo.my.id/apk`).
 */
export const GET: RequestHandler = async () => {
	const file = globalThis.Bun.file(apkPath(NUVIO_DATA_DIR));
	if (!(await file.exists())) {
		error(404, m.apk_unavailable());
	}
	const version = await apkVersion(NUVIO_DATA_DIR);
	const name = version ? `CINEVO-${version.versionName}.apk` : "CINEVO.apk";
	return new Response(file, {
		headers: {
			"cache-control": "no-cache",
			"content-disposition": `attachment; filename="${name}"`,
			"content-length": String(file.size),
			"content-type": "application/vnd.android.package-archive",
			"x-content-type-options": "nosniff",
		},
	});
};
