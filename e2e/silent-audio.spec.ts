import { expect, test } from "@playwright/test";
import { collectRuntimeErrors } from "./errors.ts";

declare global {
	interface Window {
		/** The audio channel count of each init segment handed to MSE. */
		__sourceChannels: number[];
	}
}

// The webm harness clip has working Vorbis audio : the silent-media detector
// must not false-flag it, and the rework must not throw.
test("silent-media detector does not false-flag a normal clip", async ({
	page,
}) => {
	const errors = collectRuntimeErrors(page);

	await page.goto("/dev/player?src=/e2e/sample.webm");
	await page.waitForLoadState("networkidle");

	await page.evaluate(() => {
		const v = document.querySelector("video");
		if (v) {
			v.loop = true;
			void v.play().catch(() => {});
		}
	});

	// Let it play well past the detector's evaluation window.
	await page.waitForTimeout(12_000);

	await expect(page.getByText(/without sound|no audio/i)).toHaveCount(0);
	// Audio the browser decodes by itself is left to `<video>` : no re-mux.
	expect(
		await page.evaluate(() => document.querySelector("video")?.currentSrc),
	).toContain("/e2e/sample.webm");
	expect(errors, "runtime errors").toEqual([]);
});

// VP9 + AC-3 5.1 : Chromium plays the picture and drops the audio track. The
// player reads the file's tracks as playback starts and converts straight away,
// long before the silence detector (~8s in) could have flagged anything.
test("an undecodable audio track is converted as playback starts", async ({
	page,
}) => {
	const errors = collectRuntimeErrors(page);

	await page.goto("/dev/player?src=/e2e/ac3.mkv");

	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const video = document.querySelector("video") as
						| (HTMLVideoElement & { webkitAudioDecodedByteCount?: number })
						| null;
					void video?.play().catch(() => {});
					return Boolean(
						video?.currentSrc.startsWith("blob:") &&
							(video.webkitAudioDecodedByteCount ?? 0) > 0,
					);
				}),
			{ timeout: 15_000 },
		)
		.toBe(true);

	await page.waitForTimeout(1000);
	await expect(page.getByText(/no sound/i)).toHaveCount(0);
	expect(errors, "runtime errors").toEqual([]);
});

// VP9 + a loud AAC 5.1 : Chromium decodes it, but folds it to stereo by adding
// the center, surrounds and LFE into each side with no headroom, so a loud
// scene clips (+8 dB on this clip). On a device that plays out stereo, as this
// browser does and every phone, the player folds and limits it itself and
// hands MSE stereo.
test("surround the browser would fold itself is folded to stereo", async ({
	page,
}) => {
	const errors = collectRuntimeErrors(page);
	await page.addInitScript(() => {
		window.__sourceChannels = [];
		const isInit = (bytes: Uint8Array) =>
			["ftyp", "moov"].includes(String.fromCharCode(...bytes.subarray(4, 8)));
		const append = SourceBuffer.prototype.appendBuffer;
		SourceBuffer.prototype.appendBuffer = function (
			this: SourceBuffer,
			data: BufferSource,
		) {
			const bytes = ArrayBuffer.isView(data)
				? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
				: new Uint8Array(data);
			// The sample entry's channel count sits 20 bytes past its type.
			const head = String.fromCharCode(...bytes.subarray(0, 4096));
			const entry = head.indexOf("mp4a");
			if (isInit(bytes) && entry >= 0) {
				window.__sourceChannels.push(
					(bytes[entry + 20] << 8) | bytes[entry + 21],
				);
			}
			append.call(this, data);
		};
	});

	await page.goto("/dev/player?src=/e2e/aac-surround.mkv");

	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const video = document.querySelector("video") as
						| (HTMLVideoElement & { webkitAudioDecodedByteCount?: number })
						| null;
					void video?.play().catch(() => {});
					return Boolean(
						video?.currentSrc.startsWith("blob:") &&
							(video.webkitAudioDecodedByteCount ?? 0) > 0,
					);
				}),
			{ timeout: 15_000 },
		)
		.toBe(true);
	const channels = await page.evaluate(() => window.__sourceChannels);
	expect(channels.length).toBeGreaterThan(0);
	expect(new Set(channels)).toEqual(new Set([2]));
	expect(errors, "runtime errors").toEqual([]);
});

// `<video>` refuses the file (its own request gets garbage) while `fetch` still
// reads it : what a container the browser doesn't play looks like.
test("a file the video element refuses is re-muxed in the browser", async ({
	page,
}) => {
	const errors = collectRuntimeErrors(page);
	await page.route("**/e2e/ac3.mkv", (route) =>
		route.request().resourceType() === "media"
			? route.fulfill({
					status: 200,
					contentType: "video/x-matroska",
					body: "not a video",
				})
			: route.continue(),
	);

	await page.goto("/dev/player?src=/e2e/ac3.mkv");

	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const video = document.querySelector("video");
					void video?.play().catch(() => {});
					return Boolean(
						video?.currentSrc.startsWith("blob:") && video.currentTime > 1,
					);
				}),
			{ timeout: 20_000 },
		)
		.toBe(true);
	await expect(page.getByText(/can't play/i)).toHaveCount(0);
	expect(errors, "runtime errors").toEqual([]);
});
