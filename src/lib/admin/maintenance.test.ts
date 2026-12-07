import { Database } from "bun:sqlite";
import { describe, expect, it } from "vitest";
import { DatabaseService } from "#lib/services/database.service.js";
import {
	DEFAULT_MAINTENANCE_MESSAGE,
	openDuringMaintenance,
} from "./maintenance.ts";
import { maintenanceState, setMaintenance } from "./maintenance-data.ts";

describe("openDuringMaintenance", () => {
	it("holds pages and their data", () => {
		expect(openDuringMaintenance("/", true)).toBe(false);
		expect(openDuringMaintenance("/search", true)).toBe(false);
		expect(openDuringMaintenance("/search/__data.json", true)).toBe(false);
		expect(openDuringMaintenance("/_app/remote/abc/def", true)).toBe(false);
	});

	it("lets through files, the webhook, the health probe and its own page", () => {
		for (const path of [
			"/maintenance",
			"/api/health",
			"/api/payments/binderpay",
			"/_app/immutable/entry/start.js",
			"/_app/version.json",
			"/manifest.webmanifest",
			"/service-worker.js",
			"/logo-text.webp",
		]) {
			expect(openDuringMaintenance(path, true), path).toBe(true);
		}
	});

	it("lets the signed-out reach the sign-in page, not the signed-in", () => {
		expect(openDuringMaintenance("/auth/sign-in", false)).toBe(true);
		expect(openDuringMaintenance("/_app/remote/abc/signIn", false)).toBe(true);
		expect(openDuringMaintenance("/auth/sign-in", true)).toBe(false);
	});
});

describe("maintenance settings", () => {
	it("is off with the default message until set, and keeps the admin's words", () => {
		const db = DatabaseService.migrate(new Database(":memory:"));
		expect(maintenanceState(db)).toEqual({
			enabled: false,
			message: DEFAULT_MAINTENANCE_MESSAGE,
		});
		expect(maintenanceState(null).enabled).toBe(false);
		setMaintenance(db, { enabled: true, message: "  Back at 10pm.  " });
		expect(maintenanceState(db)).toEqual({
			enabled: true,
			message: "Back at 10pm.",
		});
		setMaintenance(db, { enabled: false, message: "" });
		expect(maintenanceState(db)).toEqual({
			enabled: false,
			message: DEFAULT_MAINTENANCE_MESSAGE,
		});
	});
});
