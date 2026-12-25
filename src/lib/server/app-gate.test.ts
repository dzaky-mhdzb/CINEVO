import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appMustUpdate } from "./app-gate.js";

let dataDir: string;

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "app-gate-"));
	await mkdir(join(dataDir, "apps"));
});

afterEach(() => rm(dataDir, { recursive: true, force: true }));

function publish(versionName: string) {
	return writeFile(
		join(dataDir, "apps", "android.json"),
		JSON.stringify({ versionCode: 5, versionName }),
	);
}

const native = (version: string) => `CinevoApp/${version} (Android)`;

describe("appMustUpdate", () => {
	it("holds every app version behind the published one", async () => {
		await publish("2.0.10");
		const at = (agent: string) => appMustUpdate(agent, "/", dataDir);
		expect(await at(native("2.0.9"))).toBe(true);
		expect(await at("Mozilla/5.0 wv CinevoApp/1.1.0 (Android TV)")).toBe(true);
		expect(await at(native("2.0.10"))).toBe(false);
		expect(await at(native("2.1.0"))).toBe(false);
	});

	it("leaves browsers alone", async () => {
		await publish("2.0.2");
		expect(await appMustUpdate("Mozilla/5.0 Chrome/140", "/", dataDir)).toBe(
			false,
		);
		expect(await appMustUpdate(null, "/", dataDir)).toBe(false);
	});

	it("keeps the update and the sync of what was watched open", async () => {
		await publish("2.0.2");
		const at = (path: string) => appMustUpdate(native("2.0.0"), path, dataDir);
		for (const path of [
			"/update",
			"/apk",
			"/apk/version",
			"/api/app/v1/sync",
			"/logo-text.webp",
		]) {
			expect(await at(path)).toBe(false);
		}
		expect(await at("/api/app/v1/home")).toBe(true);
		expect(await at("/detail/movie/tt1")).toBe(true);
	});

	it("holds nobody when no usable version is published", async () => {
		expect(await appMustUpdate(native("1.0.0"), "/", dataDir)).toBe(false);
		await publish("next");
		expect(await appMustUpdate(native("1.0.0"), "/", dataDir)).toBe(false);
	});
});
