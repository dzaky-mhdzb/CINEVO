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

/** The buffered range holding `time`, with the keyframe tolerance. */
export function rangeAt(
	ranges: readonly TimeRange[],
	time: number,
): TimeRange | null {
	return (
		ranges.find(
			(range) => range.start <= time + START_TOLERANCE && range.end >= time,
		) ?? null
	);
}

/** Within a hair of the film's end: nothing left to fetch past it. */
const END_TOLERANCE = 0.5;

/**
 * What a seek to `target` asks of the pipeline, which keeps what it buffered
 * before (a seek back into it plays at once) and writes the range starting at
 * `pipelineFrom`:
 * - `target` is in no range: restart there;
 * - `target` is in an earlier range the pipeline no longer writes: restart at
 *   that range's end, so playback runs on past it without refetching it;
 * - `target` is in the pipeline's own range (or a range reaching the end of
 *   the film): nothing to do.
 */
export function seekRestart(
	ranges: readonly TimeRange[],
	target: number,
	pipelineFrom: number | null,
	duration: number,
): number | null {
	const range = rangeAt(ranges, target);
	if (!range) {
		return target;
	}
	const writing =
		pipelineFrom !== null &&
		range.start <= pipelineFrom + START_TOLERANCE &&
		range.end >= pipelineFrom;
	if (writing || range.end >= duration - END_TOLERANCE) {
		return null;
	}
	return range.end;
}

/**
 * Where the pipeline's output ran into media kept from before: its range now
 * reaches past where that media started (`keptFrom`, noted when it started).
 * The end of that media is where to carry on, instead of rewriting it. `null`
 * while it hasn't got there.
 */
export function mergedInto(
	range: TimeRange | null,
	keptFrom: number,
): number | null {
	return range && range.end > keptFrom ? range.end : null;
}

/** Where the first range starting past `time` begins; infinity for none. */
export function nextRangeStart(
	ranges: readonly TimeRange[],
	time: number,
): number {
	let next = Number.POSITIVE_INFINITY;
	for (const range of ranges) {
		if (range.start > time && range.start < next) {
			next = range.start;
		}
	}
	return next;
}

/**
 * The spans to drop when the buffer is full: what lies more than `behind`
 * seconds behind the playhead, and media kept past the pipeline's own range
 * (`pipelineEnd`), which it will rewrite when it gets there anyway.
 */
export function evictable(
	ranges: readonly TimeRange[],
	currentTime: number,
	pipelineEnd: number,
	behind: number,
): TimeRange[] {
	const spans: TimeRange[] = [];
	const cutoff = currentTime - behind;
	if (ranges.some((range) => range.start < cutoff)) {
		spans.push({ start: 0, end: cutoff });
	}
	if (ranges.some((range) => range.end > pipelineEnd + END_TOLERANCE)) {
		spans.push({
			start: pipelineEnd + END_TOLERANCE,
			end: Number.POSITIVE_INFINITY,
		});
	}
	return spans;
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
