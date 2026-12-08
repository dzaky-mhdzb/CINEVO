import { expect, type Page, test } from "@playwright/test";
import { collectRuntimeErrors } from "./errors.ts";

// dual-aac-hot.mkv : VP9 with two stereo AAC dubs, "Ita AAC" (default) then
// "Jpn AAC", mastered hot : both decode to about ±1.1, past full scale.
// Chromium can't switch a file's audio tracks, so the player re-muxes it on
// any device.
const HOT = "/dev/player?src=/e2e/dual-aac-hot.mkv";

/**
 * Plays the hot clip on its `audio` track and returns the loudest sample
 * `<video>` puts out over three seconds, in either channel, as Web Audio
 * hears it.
 */
async function playedPeak(page: Page, audio = 0): Promise<number> {
	await page.goto(`${HOT}&audio=${audio}`);
	// A click first, so the page may start audio of its own.
	await page.mouse.click(2, 2);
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
	return page.evaluate(async () => {
		const video = document.querySelector("video");
		if (!video) {
			return Number.NaN;
		}
		const context = new AudioContext({ sampleRate: 48_000 });
		const source = context.createMediaElementSource(video);
		const split = context.createChannelSplitter(2);
		// An analyser hears its input folded to mono : one per channel.
		const analysers = [0, 1].map((channel) => {
			const analyser = new AnalyserNode(context, { fftSize: 32_768 });
			split.connect(analyser, channel);
			return analyser;
		});
		source.connect(split);
		source.connect(context.destination);
		await context.resume();
		const samples = new Float32Array(32_768);
		let peak = 0;
		// Each read holds the last 0.68 s: read every 0.1 s, nothing is missed.
		const timer = setInterval(() => {
			for (const analyser of analysers) {
				analyser.getFloatTimeDomainData(samples);
				for (const sample of samples) {
					peak = Math.max(peak, Math.abs(sample));
				}
			}
		}, 100);
		await new Promise((resolve) => setTimeout(resolve, 3000));
		clearInterval(timer);
		await context.close();
		return peak;
	});
}

// Copied untouched, as the file has it : a computer's mixer has the headroom
// for peaks past full scale.
test("a computer copies a stereo dub untouched", async ({ page }) => {
	const errors = collectRuntimeErrors(page);
	expect(await playedPeak(page)).toBeGreaterThan(1);
	expect(errors, "runtime errors").toEqual([]);
});

test.describe("a phone", () => {
	test.use({
		viewport: { width: 844, height: 390 },
		isMobile: true,
		hasTouch: true,
	});

	// The phone would clip those peaks, and the dub crackled : each track is
	// re-encoded through the limiter, like surround folded to stereo.
	for (const [audio, dub] of [
		[0, "Italian"],
		[1, "Japanese"],
	] as const) {
		test(`limits the ${dub} dub, mastered hot`, async ({ page }) => {
			const errors = collectRuntimeErrors(page);
			expect(await playedPeak(page, audio)).toBeLessThan(0.9);
			expect(errors, "runtime errors").toEqual([]);
		});
	}
});
