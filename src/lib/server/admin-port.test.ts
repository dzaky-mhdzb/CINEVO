import { describe, expect, it } from "vitest";
import { isAdminPath, servedOnAdminPort } from "./admin-port.ts";

describe("servedOnAdminPort", () => {
	it("serves the dashboard, its sign-in and the build", () => {
		for (const path of [
			"/admin",
			"/admin/login",
			"/_app/immutable/entry/start.js",
			"/service-worker.js",
			"/manifest.webmanifest",
		]) {
			expect(servedOnAdminPort(path)).toBe(true);
		}
	});

	it("serves the offline shell the service worker caches", () => {
		expect(servedOnAdminPort("/offline")).toBe(true);
		expect(servedOnAdminPort("/offline/__data.json")).toBe(true);
	});

	it("sends the site's own pages to the dashboard", () => {
		for (const path of [
			"/",
			"/auth/sign-in",
			"/discover",
			"/offline-media/1/a.mp4",
			"/administrator",
		]) {
			expect(servedOnAdminPort(path)).toBe(false);
		}
	});
});

describe("isAdminPath", () => {
	it("matches /admin and below only", () => {
		expect(isAdminPath("/admin")).toBe(true);
		expect(isAdminPath("/admin/login")).toBe(true);
		expect(isAdminPath("/administrator")).toBe(false);
		expect(isAdminPath("/offline")).toBe(false);
	});
});
