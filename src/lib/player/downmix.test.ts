import { describe, expect, it } from "vitest";
import { downmixInto, downmixToStereo, StereoLimiter } from "./downmix.ts";

describe("downmixToStereo", () => {
	const only = (channels: number, lit: number) =>
		Array.from(
			{ length: channels },
			(_, channel) => new Float32Array([channel === lit ? 1 : 0]),
		);

	it("keeps the center of a 7.1 track in both ears", () => {
		const [left, right] = downmixToStereo(only(8, 2));
		expect(left).toBeCloseTo(Math.SQRT1_2);
		expect(right).toBeCloseTo(Math.SQRT1_2);
	});

	it("keeps the center of 3.0, 5.0 and 6.1 tracks", () => {
		for (const channels of [3, 5, 7]) {
			const [left, right] = downmixToStereo(only(channels, 2));
			expect(left).toBeCloseTo(Math.SQRT1_2);
			expect(right).toBeCloseTo(Math.SQRT1_2);
		}
	});

	it("sends each surround to its own side and drops LFE", () => {
		expect([...downmixToStereo(only(6, 4))]).toEqual([
			expect.closeTo(Math.SQRT1_2),
			0,
		]);
		expect([...downmixToStereo(only(8, 7))]).toEqual([
			0,
			expect.closeTo(Math.SQRT1_2),
		]);
		expect([...downmixToStereo(only(6, 3))]).toEqual([0, 0]);
	});

	it("plays mono in both ears and passes stereo through", () => {
		expect([...downmixToStereo([new Float32Array([0.5])])]).toEqual([0.5, 0.5]);
		expect([
			...downmixToStereo([
				new Float32Array([0.1, 0.2]),
				new Float32Array([0.3, 0.4]),
			]),
		]).toEqual([
			expect.closeTo(0.1),
			expect.closeTo(0.2),
			expect.closeTo(0.3),
			expect.closeTo(0.4),
		]);
	});
});

describe("downmixInto", () => {
	it("overwrites what the buffers held, as the worklet reuses them", () => {
		const left = new Float32Array([9, 9]);
		const right = new Float32Array([9, 9]);
		const planes = Array.from({ length: 8 }, (_, channel) =>
			new Float32Array(2).fill(channel === 0 ? 0.5 : 0),
		);
		downmixInto(planes, left, right);
		expect([...left]).toEqual([0.5, 0.5]);
		expect([...right]).toEqual([0, 0]);
	});
});

describe("StereoLimiter", () => {
	const RATE = 48_000;
	const peakOf = (...planes: Float32Array[]) =>
		Math.max(...planes.flatMap((plane) => [...plane].map(Math.abs)));

	it("leaves a signal under the ceiling untouched", () => {
		const left = Float32Array.from([0.1, -0.5, 0.8]);
		const right = Float32Array.from([-0.2, 0.4, -0.85]);
		new StereoLimiter(0.9).process(left, right, RATE);
		expect([...left]).toEqual([...Float32Array.from([0.1, -0.5, 0.8])]);
		expect([...right]).toEqual([...Float32Array.from([-0.2, 0.4, -0.85])]);
	});

	it("keeps a 5.1 fold-down that sums past full scale under the ceiling", () => {
		const frames = 4096;
		const loud = () =>
			Float32Array.from({ length: frames }, (_, i) => Math.sin(i / 7));
		const [left, right] = (() => {
			const stereo = downmixToStereo([
				loud(),
				loud(),
				loud(),
				loud(),
				loud(),
				loud(),
			]);
			return [stereo.subarray(0, frames), stereo.subarray(frames)];
		})();
		expect(peakOf(left, right)).toBeGreaterThan(2);
		new StereoLimiter(0.9).process(left, right, RATE);
		expect(peakOf(left, right)).toBeLessThanOrEqual(0.9 + 1e-6);
	});

	it("carries its gain across calls and recovers after the peak", () => {
		const limiter = new StereoLimiter(0.9, 0.05);
		limiter.process(Float32Array.from([2]), Float32Array.from([2]), RATE);
		const quiet = () => new Float32Array(RATE).fill(0.5);
		const left = quiet();
		limiter.process(left, quiet(), RATE);
		// Still reduced right after the peak, back to unity a second later.
		expect(left[0]).toBeLessThan(0.5);
		expect(left[RATE - 1]).toBeCloseTo(0.5, 3);
	});
});
