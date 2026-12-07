import { describe, expect, it } from "vitest";
import {
	adminUrl,
	isAdminPath,
	servedOnAdminPort,
	siteUrl,
} from "./admin-port.ts";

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

describe("links between the site and the dashboard", () => {
	const site = new URL("http://192.168.1.5:3000/discover");
	const admin = new URL("http://192.168.1.5:3001/admin?tab=users");

	it("swap the port on the same host by default", () => {
		expect(adminUrl(site, 3001)).toBe("http://192.168.1.5:3001/admin");
		expect(siteUrl(admin, 3000)).toBe("http://192.168.1.5:3000/");
	});

	it("use the public addresses behind a tunnel", () => {
		const tunneled = new URL("https://cinevo.example.com/discover");
		expect(adminUrl(tunneled, 3001, "https://admin.example.com")).toBe(
			"https://admin.example.com/admin",
		);
		expect(
			siteUrl(
				new URL("https://admin.example.com/admin"),
				3000,
				"https://cinevo.example.com",
			),
		).toBe("https://cinevo.example.com/");
	});
});
