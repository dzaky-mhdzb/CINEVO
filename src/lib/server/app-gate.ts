import { androidAppVersion } from "#lib/core/android-app.js";
import { apkVersion } from "./android-apk.js";

/** Where an Android app older than the published one is sent. */
export const UPDATE_PATH = "/update";

// What an old app still needs: the update itself, and to hand over what was
// watched on it.
const OPEN_PREFIXES = [
	UPDATE_PATH,
	"/apk",
	"/api/app/v1/sync",
	"/api/health",
	"/_app/immutable/",
	"/_app/version.json",
];

function staysOpen(path: string): boolean {
	if (
		OPEN_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix))
	) {
		return true;
	}
	// Icons, fonts, the service worker: the update page is drawn with them.
	return /\.[a-z0-9]{1,12}$/i.test(path) && !path.endsWith(".json");
}

function isOlder(version: readonly number[], than: string): boolean {
	const published = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(than);
	if (!published) {
		return false;
	}
	for (let i = 0; i < 3; i++) {
		const wanted = Number(published[i + 1] ?? 0);
		if (version[i] !== wanted) {
			return version[i] < wanted;
		}
	}
	return false;
}

/**
 * Whether this request comes from an Android app that has to be updated
 * first. Everyone gets the same APK, so any version behind the published one
 * is too old. Browsers, and an app when nothing is published, never are.
 */
export async function appMustUpdate(
	userAgent: string | null,
	path: string,
	dataDir: string,
): Promise<boolean> {
	const version = androidAppVersion(userAgent);
	if (!version || staysOpen(path)) {
		return false;
	}
	const published = await apkVersion(dataDir);
	return published !== null && isOlder(version, published.versionName);
}
