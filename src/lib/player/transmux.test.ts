import { describe, expect, it } from "vitest";
import {
	aacChannelConfiguration,
	audioTrackLabel,
	bufferedAhead,
	foldsDown,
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
