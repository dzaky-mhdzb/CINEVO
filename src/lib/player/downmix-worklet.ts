import { downmixInto, StereoLimiter } from "#lib/player/downmix.js";

declare class AudioWorkletProcessor {}
declare function registerProcessor(
	name: string,
	processor: new () => AudioWorkletProcessor,
): void;
/** The context's rate, a global of the audio worklet scope. */
declare const sampleRate: number;

/**
 * The volume boost on the audio thread: our stereo fold, the boost's gain,
 * then a peak limiter. A DynamicsCompressorNode let a boosted loud scene past
 * full scale (its attack lags, and it adds make-up gain of its own), and the
 * speakers clipped it; the limiter can't overshoot.
 */
registerProcessor(
	"stereo-boost",
	class extends AudioWorkletProcessor {
		static get parameterDescriptors() {
			return [
				{
					name: "gain",
					defaultValue: 1,
					minValue: 0,
					maxValue: 4,
					automationRate: "k-rate",
				},
			];
		}

		readonly #limiter = new StereoLimiter();

		process(
			inputs: Float32Array[][],
			outputs: Float32Array[][],
			parameters: Record<string, Float32Array>,
		): boolean {
			const planes = inputs[0];
			const [left, right] = outputs[0];
			if (planes.length > 0) {
				downmixInto(planes, left, right);
				const gain = parameters.gain[0];
				for (let frame = 0; frame < left.length; frame++) {
					left[frame] *= gain;
					right[frame] *= gain;
				}
				this.#limiter.process(left, right, sampleRate);
			}
			return true;
		}
	},
);
