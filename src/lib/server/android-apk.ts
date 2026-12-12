import { join } from "node:path";

/**
 * The Android app is published by copying it into the data dir, not the
 * image: `<NUVIO_DATA_DIR>/apps/cinevo.apk` and `apps/android.json`
 * (`{ "versionCode": 2, "versionName": "1.0.1" }`). The app checks the JSON
 * on launch to offer an update; see `docs/android.md`.
 */
export interface ApkVersion {
	versionCode: number;
	versionName: string;
}

export function apkPath(dataDir: string): string {
	return join(dataDir, "apps", "cinevo.apk");
}

// A version name ends up in a download's file name (a header): plain only.
const VERSION_NAME = /^[0-9A-Za-z][0-9A-Za-z._-]{0,31}$/;

/** The published version, or null when nothing (or nothing valid) is there. */
export async function apkVersion(dataDir: string): Promise<ApkVersion | null> {
	const file = globalThis.Bun.file(join(dataDir, "apps", "android.json"));
	if (!(await file.exists())) {
		return null;
	}
	const parsed: unknown = await file.json().catch(() => null);
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		!("versionCode" in parsed) ||
		!Number.isSafeInteger(parsed.versionCode) ||
		(parsed.versionCode as number) < 1
	) {
		return null;
	}
	const versionCode = parsed.versionCode as number;
	const versionName =
		"versionName" in parsed &&
		typeof parsed.versionName === "string" &&
		VERSION_NAME.test(parsed.versionName)
			? parsed.versionName
			: String(versionCode);
	return { versionCode, versionName };
}
