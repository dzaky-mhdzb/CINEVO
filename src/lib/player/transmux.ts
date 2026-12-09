/**
 * Pure helpers for the in-browser audio fix (`transmux-session.ts`) : a file
 * whose audio codec the browser can't decode is re-muxed on the fly, video
 * untouched, audio decoded in WASM and re-encoded to stereo.
 */

export interface TimeRange {
	start: number;
	end: number;
}

/** A media element's `buffered` (or a source buffer's) as plain ranges. */
export function timeRanges(buffered: TimeRanges): TimeRange[] {
	const list: TimeRange[] = [];
	for (let index = 0; index < buffered.length; index++) {
		list.push({ start: buffered.start(index), end: buffered.end(index) });
	}
	return list;
}

/** A keyframe-aligned restart can begin a hair after the time asked for. */
const START_TOLERANCE = 0.5;

/**
 * Seconds buffered past `currentTime` in the range holding it, or 0 when the
 * playhead sits outside every range (a seek the pipeline has to restart for).
 */
export function bufferedAhead(
	ranges: readonly TimeRange[],
	currentTime: number,
): number {
	for (const range of ranges) {
		if (
			range.start <= currentTime + START_TOLERANCE &&
			range.end >= currentTime
		) {
			return range.end - currentTime;
		}
	}
	return 0;
}

/**
 * The playhead sits in a hole with media buffered further on: what a managed
 * source (WebKit's `ManagedMediaSource`) leaves when it evicts the range just
 * ahead of the playhead under memory pressure. The pipeline has already
 * written past it and won't fill it on its own, so playback would wait there
 * forever. A playhead past every range is not one: the pipeline is just behind.
 */
export function stalledOnGap(
	ranges: readonly TimeRange[],
	currentTime: number,
): boolean {
	return (
		bufferedAhead(ranges, currentTime) === 0 &&
		ranges.some((range) => range.start > currentTime)
	);
}

/**
 * Whether a track has more channels than the device plays out, so `<video>`
 * would fold it to stereo itself. Chrome's fold adds the center, the surrounds
 * and the LFE into each side at -3 dB and never scales the sum back, so a loud
 * scene clips: on a phone, which plays out two channels, every 5.1 track the
 * browser decodes on its own (AAC, Opus, FLAC) crackled. Such a track is
 * folded and limited here instead. A device reporting fewer than two output
 * channels still gets stereo, so it counts as two.
 */
export function foldsDown(channels: number, outputChannels: number): boolean {
	return channels > Math.max(outputChannels, 2);
}

/** The MSE type string for the re-muxed fragments, from two codec strings. */
export function transmuxMime(videoCodec: string, audioCodec: string): string {
	return `video/mp4; codecs="${videoCodec}, ${audioCodec}"`;
}

/** `count` bits of `bytes` from bit `offset`, high bit first; null past the end. */
function bitsAt(
	bytes: Uint8Array,
	offset: number,
	count: number,
): number | null {
	if (offset + count > bytes.length * 8) {
		return null;
	}
	let value = 0;
	for (let position = offset; position < offset + count; position++) {
		value = value * 2 + ((bytes[position >> 3] >> (7 - (position % 8))) & 1);
	}
	return value;
}

/**
 * The channel configuration an AAC AudioSpecificConfig declares, or null when
 * the bytes end first. 0 means the speaker layout is spelled out in a
 * program_config_element instead, as many 7.1 encodes do; Chrome's MSE refuses
 * that, though its decoder plays it.
 */
export function aacChannelConfiguration(config: Uint8Array): number | null {
	// audioObjectType: 5 bits, where 31 escapes to 6 more.
	let offset = bitsAt(config, 0, 5) === 31 ? 11 : 5;
	// samplingFrequencyIndex: 4 bits, where 15 escapes to a 24-bit frequency.
	offset += bitsAt(config, offset, 4) === 15 ? 28 : 4;
	return bitsAt(config, offset, 4);
}

/** A track's own name, else its language, else `fallback`. */
export function audioTrackLabel(
	track: { name: string | null; languageCode: string },
	fallback: string,
): string {
	if (track.name) {
		return track.name;
	}
	return track.languageCode && track.languageCode !== "und"
		? track.languageCode
		: fallback;
}
