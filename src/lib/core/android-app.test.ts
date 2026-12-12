import { describe, expect, it } from "vitest";
import {
	androidAppVersion,
	appSignsInWithGoogle,
	canInstallAndroidApp,
	isAndroidAppAgent,
} from "./android-app.ts";

const WEBVIEW =
	"Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36";

describe("androidAppVersion", () => {
	it("reads the version the app names itself with", () => {
		expect(androidAppVersion(`${WEBVIEW} CinevoApp/1.1.0`)).toEqual([1, 1, 0]);
		expect(androidAppVersion(`${WEBVIEW} CinevoApp/2.10`)).toEqual([2, 10, 0]);
		expect(androidAppVersion(WEBVIEW)).toBeNull();
		expect(androidAppVersion(undefined)).toBeNull();
	});
});

describe("appSignsInWithGoogle", () => {
	it("is the app on a phone, from 1.1.0", () => {
		expect(appSignsInWithGoogle(`${WEBVIEW} CinevoApp/1.1.0`)).toBe(true);
		expect(appSignsInWithGoogle(`${WEBVIEW} CinevoApp/1.2.0`)).toBe(true);
		expect(appSignsInWithGoogle(`${WEBVIEW} CinevoApp/2.0.0`)).toBe(true);
	});

	it("isn't an older app, a TV, or a browser", () => {
		expect(appSignsInWithGoogle(`${WEBVIEW} CinevoApp/1.0.9`)).toBe(false);
		expect(appSignsInWithGoogle(`${WEBVIEW} CinevoApp/0.9.0`)).toBe(false);
		expect(
			appSignsInWithGoogle(`${WEBVIEW} CinevoApp/1.1.0 (Android TV)`),
		).toBe(false);
		expect(appSignsInWithGoogle(WEBVIEW)).toBe(false);
		expect(appSignsInWithGoogle(null)).toBe(false);
	});
});

describe("isAndroidAppAgent", () => {
	it("knows the app's WebView, on a phone and on a TV", () => {
		const webView =
			"Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36";
		expect(isAndroidAppAgent(`${webView} CinevoApp/1.0.0`)).toBe(true);
		expect(isAndroidAppAgent(`${webView} CinevoApp/1.0.0 (Android TV)`)).toBe(
			true,
		);
	});

	it("leaves browsers and a missing agent alone", () => {
		expect(
			isAndroidAppAgent(
				"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
			),
		).toBe(false);
		expect(isAndroidAppAgent(null)).toBe(false);
	});
});

describe("canInstallAndroidApp", () => {
	it("offers the APK to a browser on Android only", () => {
		expect(
			canInstallAndroidApp(
				"Mozilla/5.0 (Linux; Android 11; BRAVIA 4K) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
			),
		).toBe(true);
		expect(
			canInstallAndroidApp(
				"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36",
			),
		).toBe(true);
		expect(
			canInstallAndroidApp(
				"Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 SamsungBrowser/4.0 TV Safari/537.36",
			),
		).toBe(false);
		expect(
			canInstallAndroidApp(
				"Mozilla/5.0 (Linux; Android 11; wv) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 CinevoApp/1.0.0 (Android TV)",
			),
		).toBe(false);
	});
});
