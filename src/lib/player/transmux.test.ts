import { describe, expect, it } from "vitest";
import {
	aacChannelConfiguration,
	audioTrackLabel,
	bufferedAhead,
	evictable,
	foldsDown,
	mergedInto,
	nextRangeStart,
	seekRestart,
	stalledOnGap,
	transmuxMime,
} from "./transmux.ts";

describe("stalledOnGap", () => {
	it("spots a hole at the playhead with media buffered after it", () => {
		// A managed source evicted 40–55 while the pipeline had written to 70.
		expect(
			stalledOnGap(
				[
					{ start: 0, end: 40 },
					{ start: 55, end: 70 },
				],
				40.2,
			),
		).toBe(true);
	});

	it("is false while the playhead is inside a range", () => {
		expect(stalledOnGap([{ start: 0, end: 40 }], 12)).toBe(false);
	});

	it("is false past every range: the pipeline is only behind", () => {
		expect(stalledOnGap([{ start: 0, end: 40 }], 41)).toBe(false);
		expect(stalledOnGap([], 0)).toBe(false);
	});
});

const bytes = (...values: number[]) => new Uint8Array(values);

describe("aacChannelConfiguration", () => {
	it("reads the configuration of a plain AAC track", () => {
		// AAC LC, 44.1 kHz, stereo.
		expect(aacChannelConfiguration(bytes(0x12, 0x10))).toBe(2);
		// AAC LC, 48 kHz, 5.1.
		expect(aacChannelConfiguration(bytes(0x11, 0xb0))).toBe(6);
	});

	it("is 0 for a 7.1 track whose layout is in a program_config_element", () => {
		// A 2160p release's own config: AAC LC, 48 kHz, then the PCE
		// (C, L/R, two back pairs, LFE). Chrome's MSE refused it.
		expect(
			aacChannelConfiguration(
				bytes(0x11, 0x80, 0x04, 0xc8, 0x09, 0x00, 0x01, 0x08, 0xc8, 0, 0, 0),
			),
		).toBe(0);
	});

	it("skips an escaped object type and an explicit frequency", () => {
		// HE-AAC signalled explicitly (type 5): the configuration still
		// follows the first frequency index.
		expect(aacChannelConfiguration(bytes(0x2b, 0x11, 0x88, 0x00))).toBe(2);
		// 11111 001010 (object type 31, escaped to 42), 1111 (index 15) and a
		// 24-bit 48000, then 0001: configuration 1.
		expect(
			aacChannelConfiguration(bytes(0xf9, 0x5e, 0x01, 0x77, 0x00, 0x20)),
		).toBe(1);
	});

	it("is null when the config ends early", () => {
		expect(aacChannelConfiguration(bytes())).toBeNull();
		expect(aacChannelConfiguration(bytes(0x11))).toBeNull();
	});
});

describe("seekRestart", () => {
	const KEPT = { start: 100, end: 160 };
	const PIPELINE = { start: 300, end: 330 };
	const ranges = [KEPT, PIPELINE];

	it("restarts at a target nothing holds", () => {
		expect(seekRestart(ranges, 200, 330, 600)).toBe(200);
	});

	it("leaves a target in the pipeline's own range alone", () => {
		expect(seekRestart(ranges, 320, 330, 600)).toBeNull();
	});

	// The browser drops media behind the playhead as the film plays, the
	// keyframe the pipeline started from included: a stall on a slow network
	// must not read the pipeline's own range as media left behind.
	it("knows its own range once the browser dropped where it started", () => {
		const played = [{ start: 1190, end: 1230 }];
		expect(seekRestart(played, 1229.9, 1230, 7200)).toBeNull();
	});

	it("plays a kept range at once and carries on from its end", () => {
		expect(seekRestart(ranges, 120, 330, 600)).toBe(160);
	});

	it("needs nothing past a kept range that reaches the end", () => {
		expect(seekRestart([{ start: 550, end: 599.8 }], 560, 330, 600)).toBeNull();
	});

	it("restarts when no pipeline runs yet", () => {
		expect(seekRestart([KEPT], 120, null, 600)).toBe(160);
	});
});

describe("mergedInto", () => {
	it("is null while the output hasn't reached kept media", () => {
		expect(mergedInto({ start: 30, end: 95 }, 100)).toBeNull();
	});

	it("names the end of kept media the output ran into", () => {
		expect(mergedInto({ start: 30, end: 160 }, 100)).toBe(160);
	});

	it("is null with no range, or no kept media ahead", () => {
		expect(mergedInto(null, 100)).toBeNull();
		expect(
			mergedInto({ start: 30, end: 600 }, Number.POSITIVE_INFINITY),
		).toBeNull();
	});
});

describe("nextRangeStart", () => {
	const ranges = [
		{ start: 0, end: 50 },
		{ start: 300, end: 330 },
		{ start: 100, end: 160 },
	];

	it("finds the nearest range starting past a time", () => {
		expect(nextRangeStart(ranges, 50)).toBe(100);
		expect(nextRangeStart(ranges, 120)).toBe(300);
	});

	it("is infinity past every range", () => {
		expect(nextRangeStart(ranges, 300)).toBe(Number.POSITIVE_INFINITY);
	});
});

describe("evictable", () => {
	it("drops what lies well behind the playhead", () => {
		expect(evictable([{ start: 0, end: 100 }], 90, 100, 10)).toEqual([
			{ start: 0, end: 80 },
		]);
	});

	it("drops kept media past the pipeline's range", () => {
		expect(
			evictable(
				[
					{ start: 85, end: 120 },
					{ start: 400, end: 460 },
				],
				90,
				120,
				10,
			),
		).toEqual([{ start: 120.5, end: Number.POSITIVE_INFINITY }]);
	});

	it("has nothing to drop when the buffer is all just ahead", () => {
		expect(evictable([{ start: 85, end: 120 }], 90, 120, 10)).toEqual([]);
	});
});

describe("bufferedAhead", () => {
	it("measures the range holding the playhead", () => {
		expect(bufferedAhead([{ start: 0, end: 30 }], 10)).toBe(20);
		expect(
			bufferedAhead(
				[
					{ start: 0, end: 5 },
					{ start: 40, end: 70 },
				],
				45,
			),
		).toBe(25);
	});

	it("is 0 when the playhead is outside every range", () => {
		expect(bufferedAhead([], 10)).toBe(0);
		expect(bufferedAhead([{ start: 0, end: 30 }], 31)).toBe(0);
		expect(bufferedAhead([{ start: 150, end: 180 }], 47.7)).toBe(0);
	});

	it("tolerates a range that starts just after the playhead", () => {
		expect(bufferedAhead([{ start: 46.2, end: 80 }], 46)).toBe(34);
		expect(bufferedAhead([{ start: 47, end: 80 }], 46)).toBe(0);
	});
});

describe("foldsDown", () => {
	it("folds surround for a device that plays out stereo", () => {
		expect(foldsDown(6, 2)).toBe(true);
		expect(foldsDown(8, 2)).toBe(true);
		expect(foldsDown(3, 2)).toBe(true);
	});

	it("leaves stereo and mono to the browser", () => {
		expect(foldsDown(2, 2)).toBe(false);
		expect(foldsDown(1, 2)).toBe(false);
	});

	it("keeps surround for speakers that take it", () => {
		expect(foldsDown(6, 6)).toBe(false);
		expect(foldsDown(6, 8)).toBe(false);
		expect(foldsDown(8, 6)).toBe(true);
	});

	it("treats a device reporting no channels as stereo", () => {
		expect(foldsDown(6, 0)).toBe(true);
		expect(foldsDown(2, 0)).toBe(false);
	});
});

describe("transmuxMime", () => {
	it("pairs the video codec string with the audio one", () => {
		expect(transmuxMime("hev1.2.4.L120.B0", "mp4a.40.2")).toBe(
			'video/mp4; codecs="hev1.2.4.L120.B0, mp4a.40.2"',
		);
		expect(transmuxMime("vp09.00.10.08", "opus")).toBe(
			'video/mp4; codecs="vp09.00.10.08, opus"',
		);
	});
});

describe("audioTrackLabel", () => {
	it("prefers the name, then the language, then the fallback", () => {
		expect(
			audioTrackLabel({ name: "VF", languageCode: "fre" }, "Track 1"),
		).toBe("VF");
		expect(
			audioTrackLabel({ name: null, languageCode: "eng" }, "Track 1"),
		).toBe("eng");
		expect(
			audioTrackLabel({ name: null, languageCode: "und" }, "Track 1"),
		).toBe("Track 1");
	});
});
