import { expect, test } from "@playwright/test";
import { collectRuntimeErrors } from "./errors.ts";

// dual-aac-tone.mkv : VP9 with two stereo AAC dubs, a pure 440 Hz tone and a
// 550 Hz one. The player re-muxes it (Chromium can't switch a file's audio
// tracks) and a computer copies the AAC, whose times Matroska rounds to the
// millisecond : played with those times, the tone broke 30 times a second.
test("a copied dub plays without a break", async ({ page }) => {
	const errors = collectRuntimeErrors(page);
	await page.goto("/dev/player?src=/e2e/dual-aac-tone.mkv&audio=0");
	// A click first, so the page may start audio of its own.
	await page.mouse.click(2, 2);
	await expect
		.poll(
			() =>
				page.evaluate(() => {
					const video = document.querySelector("video");
					void video?.play().catch(() => {});
					return Boolean(
						video?.currentSrc.startsWith("blob:") && video.currentTime > 0.2,
					);
				}),
			{ timeout: 15_000 },
		)
		.toBe(true);
	const { heard, breaks } = await page.evaluate(async () => {
		const video = document.querySelector("video") as HTMLVideoElement;
		const context = new AudioContext({ sampleRate: 48_000 });
		const analyser = new AnalyserNode(context, { fftSize: 32_768 });
		context.createMediaElementSource(video).connect(analyser);
		analyser.connect(context.destination);
		await context.resume();
		// The analyser then holds the last 0.68 s, all of it from the film.
		await new Promise((resolve) => setTimeout(resolve, 2000));
		const samples = new Float32Array(32_768);
		analyser.getFloatTimeDomainData(samples);
		// Each sample of a pure tone follows from the two before it.
		const step = 2 * Math.cos((2 * Math.PI * 440) / 48_000);
		let broken = 0;
		let peak = 0;
		for (let index = 2; index < samples.length; index++) {
			const expected = step * samples[index - 1] - samples[index - 2];
			peak = Math.max(peak, Math.abs(samples[index]));
			broken += Math.abs(samples[index] - expected) > 0.005 ? 1 : 0;
		}
		await context.close();
		return { heard: peak, breaks: broken };
	});
	expect(heard).toBeGreaterThan(0.1);
	expect(breaks).toBe(0);
	expect(errors, "runtime errors").toEqual([]);
});
