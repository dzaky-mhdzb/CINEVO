import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apkPath, apkVersion } from "./android-apk.ts";

let dataDir: string;

beforeEach(() => {
	dataDir = mkdtempSync(join(tmpdir(), "cinevo-apk-"));
	mkdirSync(join(dataDir, "apps"));
});

afterEach(() => {
	rmSync(dataDir, { recursive: true, force: true });
});

function publish(json: string) {
	writeFileSync(join(dataDir, "apps", "android.json"), json);
}

describe("apkVersion", () => {
	it("reads the published version", async () => {
		publish('{"versionCode":2,"versionName":"1.0.1"}');
		expect(await apkVersion(dataDir)).toEqual({
			versionCode: 2,
			versionName: "1.0.1",
		});
	});

	it("is null with nothing published, or nothing valid", async () => {
		expect(await apkVersion(dataDir)).toBeNull();
		publish("not json");
		expect(await apkVersion(dataDir)).toBeNull();
		publish('{"versionCode":"2"}');
		expect(await apkVersion(dataDir)).toBeNull();
		publish('{"versionCode":0}');
		expect(await apkVersion(dataDir)).toBeNull();
	});

	it("names the version by its code when the name isn't plain", async () => {
		publish('{"versionCode":3}');
		expect((await apkVersion(dataDir))?.versionName).toBe("3");
		// It becomes part of a header: no quotes, spaces or line breaks.
		publish('{"versionCode":3,"versionName":"1.0\\"; x=\\"y"}');
		expect((await apkVersion(dataDir))?.versionName).toBe("3");
		publish('{"versionCode":3,"versionName":"1.0\\r\\nx: y"}');
		expect((await apkVersion(dataDir))?.versionName).toBe("3");
	});
});

describe("apkPath", () => {
	it("is the APK in the data dir's apps folder", () => {
		expect(apkPath(dataDir)).toBe(join(dataDir, "apps", "cinevo.apk"));
	});
});
