import { describe, expect, it } from "vitest";
import { steadyClock } from "./steady-audio.ts";

/** Packets as a Matroska file times them: rounded to the millisecond. */
function rounded(frames: number, rate: number, count: number, from = 0) {
	const ms = (index: number) =>
		Math.round(((from + index * frames) / rate) * 1000) / 1000;
	return Array.from({ length: count }, (_, index) => ({
		timestamp: ms(index),
		duration: ms(index + 1) - ms(index),
	}));
}

/** How many samples apart consecutive times are. */
function steps(times: number[], rate: number) {
	return times
		.slice(1)
		.map((time, index) => Math.round((time - times[index]) * rate));
}

describe("steadyClock", () => {
	it.each([
		["aac", 1024, 48_000],
		["aac", 1024, 44_100],
		["aac", 2048, 48_000],
		["mp3", 1152, 44_100],
		["ac3", 1536, 48_000],
	])(
		"puts %s packets of %i samples at %i Hz back to back",
		(codec, frames, rate) => {
			const packets = rounded(frames, rate, 5000);
			const times = packets.map(steadyClock(codec, rate));
			expect(new Set(steps(times, rate))).toEqual(new Set([frames]));
			// Never far from what the file says: the picture stays in sync.
			for (const [index, time] of times.entries()) {
				expect(Math.abs(time - packets[index].timestamp)).toBeLessThan(0.002);
			}
		},
	);

	it("keeps a real gap, and is steady again after it", () => {
		const before = rounded(1024, 48_000, 10);
		const after = rounded(1024, 48_000, 10, 48_000);
		const times = [...before, ...after].map(steadyClock("aac", 48_000));
		expect(times[10]).toBeCloseTo(1, 3);
		expect(new Set(steps(times.slice(10), 48_000))).toEqual(new Set([1024]));
	});

	it("leaves a codec it doesn't know alone", () => {
		const packets = rounded(1000, 48_000, 5);
		expect(packets.map(steadyClock("opus", 48_000))).toEqual(
			packets.map((packet) => packet.timestamp),
		);
	});
});
