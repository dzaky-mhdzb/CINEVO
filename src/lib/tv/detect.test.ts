import { describe, expect, it } from "vitest";
import { isBackKey, looksLikeTv } from "./detect.ts";

describe("looksLikeTv", () => {
	it.each([
		"Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.0) AppleWebKit/537.36 (KHTML, like Gecko) 76.0.3809.146/6.0 TV Safari/537.36",
		"Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Safari/537.36 WebAppManager",
		"Mozilla/5.0 (Linux; Android 12; BRAVIA 4K VH2 Build/STT2.230816.008) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
		"Mozilla/5.0 (Linux; Android 9; AFTMM) AppleWebKit/537.36 (KHTML, like Gecko) Silk/112.3.1 like Chrome/112.0.5615.213 Safari/537.36",
	])("knows a TV browser: %s", (agent) => {
		expect(looksLikeTv(agent, 5)).toBe(true);
	});

	it("takes an Android build without touch and without Mobile for a TV box", () => {
		const agent =
			"Mozilla/5.0 (Linux; Android 11; MIBOX4) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
		expect(looksLikeTv(agent, 0)).toBe(true);
	});

	it("leaves phones, tablets and computers alone", () => {
		const phone =
			"Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
		const tablet =
			"Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
		const desktop =
			"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
		expect(looksLikeTv(phone, 5)).toBe(false);
		expect(looksLikeTv(tablet, 10)).toBe(false);
		expect(looksLikeTv(desktop, 0)).toBe(false);
	});
});

describe("isBackKey", () => {
	it("knows the named Back keys and the Tizen / webOS codes", () => {
		expect(isBackKey({ key: "GoBack", keyCode: 0 })).toBe(true);
		expect(isBackKey({ key: "BrowserBack", keyCode: 166 })).toBe(true);
		expect(isBackKey({ key: "Unidentified", keyCode: 10_009 })).toBe(true);
		expect(isBackKey({ key: "Unidentified", keyCode: 461 })).toBe(true);
		expect(isBackKey({ key: "Escape", keyCode: 27 })).toBe(false);
	});
});
