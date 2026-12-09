import { describe, expect, it } from "vitest";
import {
	fullscreenMode,
	type VideoWithNativeFullscreen,
} from "./fullscreen.ts";

const element = { requestFullscreen: async () => undefined } as Element;
const bare = {} as Element;
const iphoneVideo = {
	webkitEnterFullscreen: () => undefined,
} as VideoWithNativeFullscreen;
const plainVideo = {} as VideoWithNativeFullscreen;

describe("fullscreenMode", () => {
	it("fullscreens the player's element where the browser can", () => {
		expect(fullscreenMode(element, iphoneVideo)).toBe("element");
	});

	it("falls back to the video's native player on an iPhone", () => {
		expect(fullscreenMode(bare, iphoneVideo)).toBe("video");
		expect(fullscreenMode(null, iphoneVideo)).toBe("video");
	});

	it("is null with neither", () => {
		expect(fullscreenMode(bare, plainVideo)).toBeNull();
		expect(fullscreenMode(null, null)).toBeNull();
	});
});
