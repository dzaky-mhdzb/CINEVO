const C = Math.SQRT1_2;

// [left, right] per channel, in FFmpeg's order (L R C LFE …). mediabunny's own
// remix keeps only L and R of a 3, 5, 7 or 8 channel track : no center, no dialogue.
const STEREO_GAINS: Record<number, [number, number][]> = {
	1: [[1, 1]],
	3: [
		[1, 0],
		[0, 1],
		[C, C],
	],
	4: [
		[1, 0],
		[0, 1],
		[C, C],
		[C, C],
	],
	5: [
		[1, 0],
		[0, 1],
		[C, C],
		[C, 0],
		[0, C],
	],
	6: [
		[1, 0],
		[0, 1],
		[C, C],
		[0, 0],
		[C, 0],
		[0, C],
	],
	7: [
		[1, 0],
		[0, 1],
		[C, C],
		[0, 0],
		[0.5, 0.5],
		[C, 0],
		[0, C],
	],
	8: [
		[1, 0],
		[0, 1],
		[C, C],
		[0, 0],
		[C, 0],
		[0, C],
		[C, 0],
		[0, C],
	],
};

/** Mixes planar channels down into `left` and `right`, overwriting them. */
export function downmixInto(
	planes: readonly Float32Array[],
	left: Float32Array,
	right: Float32Array,
): void {
	if (planes.length === 2) {
		left.set(planes[0]);
		right.set(planes[1]);
		return;
	}
	left.fill(0);
	right.fill(0);
	const gains = STEREO_GAINS[planes.length] ?? STEREO_GAINS[3];
	planes.forEach((plane, channel) => {
		const [toLeft, toRight] = gains[channel] ?? [0, 0];
		for (let frame = 0; frame < plane.length; frame++) {
			left[frame] += toLeft * plane[frame];
			right[frame] += toRight * plane[frame];
		}
	});
}

/** Planar stereo (every left frame, then every right one) from planar channels. */
export function downmixToStereo(planes: readonly Float32Array[]): Float32Array {
	const frames = planes[0]?.length ?? 0;
	const out = new Float32Array(frames * 2);
	downmixInto(planes, out.subarray(0, frames), out.subarray(frames));
	return out;
}

/**
 * Keeps a downmixed stereo signal under `ceiling`, sample by sample. Folding
 * 5.1 or 7.1 down adds the center and surrounds into each side, so a loud
 * scene sums past full scale; a float graph carries that, but an AAC or Opus
 * encoder clips it hard, which is the crackle phones played on every loud
 * moment of a re-encoded film. Gain drops at once to what the loudest sample
 * needs and recovers over `releaseSeconds`; anything already under the ceiling
 * passes through untouched. Holds its gain across calls, so one per stream.
 */
export class StereoLimiter {
	readonly #ceiling: number;
	readonly #releaseSeconds: number;
	#gain = 1;

	constructor(ceiling = 0.9, releaseSeconds = 0.25) {
		this.#ceiling = ceiling;
		this.#releaseSeconds = releaseSeconds;
	}

	/** Limits `left` and `right` in place. */
	process(left: Float32Array, right: Float32Array, sampleRate: number): void {
		const release = 1 - Math.exp(-1 / (this.#releaseSeconds * sampleRate));
		let gain = this.#gain;
		for (let frame = 0; frame < left.length; frame++) {
			const peak = Math.max(Math.abs(left[frame]), Math.abs(right[frame]));
			gain += (1 - gain) * release;
			if (peak * gain > this.#ceiling) {
				gain = this.#ceiling / peak;
			}
			left[frame] *= gain;
			right[frame] *= gain;
		}
		this.#gain = gain;
	}
}
