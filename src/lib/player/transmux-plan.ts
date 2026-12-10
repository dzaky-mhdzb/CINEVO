import {
	AudioSample,
	getFirstEncodableAudioCodec,
	type Input,
	type InputAudioTrack,
	type InputVideoTrack,
	MATROSKA,
	type MediaCodec,
	Mp4OutputFormat,
} from "mediabunny";
import { preferredTrackIndex } from "#lib/player/audio-language.js";
import { downmixToStereo, StereoLimiter } from "#lib/player/downmix.js";
import type * as mse from "#lib/player/mse.js";
import {
	aacChannelConfiguration,
	foldsDown,
	transmuxMime,
} from "#lib/player/transmux.js";

/**
 * What the in-browser fix (`transmux-session.ts`) does with a file's audio,
 * decided once as it opens: each track copied as is, or decoded and
 * re-encoded to stereo (and limited), and which track to start on.
 */

const ENCODED_CODEC_STRING = { aac: "mp4a.40.2", opus: "opus" } as const;
export type EncodedCodec = keyof typeof ENCODED_CODEC_STRING;

/**
 * Why the player asks : `probe` (every direct file, as playback starts : fix
 * when the browser can't decode its audio or switch its tracks), `silent` (it plays without
 * sound), `container` (`<video>` refused the file outright), or `subtitles`
 * (the viewer picked one of the file's own subtitles, which `<video>` can't
 * show from a Matroska file).
 */
export type TransmuxReason = "probe" | "silent" | "container" | "subtitles";

/** The audio track to start on : an explicit index, else the first in a wanted language. */
export interface AudioPreference {
	languages: string[];
	track: number | null;
}

export interface AudioPlan {
	track: InputAudioTrack;
	mime: string;
	/** MSE takes it as is : packets go through untouched. */
	copy: boolean;
	/**
	 * `<video>` would play this track as well on its own, in whatever
	 * container: it decodes the codec, and the track needs no fold to stereo.
	 */
	native: boolean;
}

export interface Opened {
	video: InputVideoTrack;
	audio: AudioPlan[];
	encoded: EncodedCodec | null;
	active: number;
	duration: number;
	/** The MSE to play it through (see `mse.ts`). */
	kind: mse.MseKind;
}

/**
 * Where the re-encoded audio's peaks are held, about -2 dBFS. A lossy encoder
 * overshoots its input's peaks, so a signal limited right at full scale (or at
 * -0.9 dB, as before) still decodes past it and clips in the phone's decoder.
 */
const ENCODE_CEILING = 0.8;

/**
 * The audio `process` step for one conversion : any channel count to stereo,
 * limited so a loud scene reaches the encoder without clipping. Stereo tracks
 * go through the limiter too: a decoded AC-3 / E-AC-3 track can sit past full
 * scale on its own, no fold-down needed, and only the fold used to be limited,
 * so a 2.0 track (the usual dub on a multi-language release) still crackled.
 */
export function stereoFolder(): (sample: AudioSample) => AudioSample {
	const limiter = new StereoLimiter(ENCODE_CEILING);
	return (sample) => {
		const frames = sample.numberOfFrames;
		const planes = Array.from(
			{ length: sample.numberOfChannels },
			(_, planeIndex) => {
				const plane = new Float32Array(frames);
				sample.copyTo(plane, { planeIndex, format: "f32-planar" });
				return plane;
			},
		);
		const stereo = downmixToStereo(planes);
		limiter.process(
			stereo.subarray(0, frames),
			stereo.subarray(frames),
			sample.sampleRate,
		);
		return new AudioSample({
			data: stereo,
			format: "f32-planar",
			numberOfChannels: 2,
			sampleRate: sample.sampleRate,
			timestamp: sample.timestamp,
		});
	};
}

async function opensNatively(input: Input): Promise<boolean> {
	return (
		(await input.getFormat()) !== MATROSKA ||
		document.createElement("video").canPlayType("video/x-matroska") !== ""
	);
}

async function encodableCodec(): Promise<EncodedCodec | null> {
	const first = await getFirstEncodableAudioCodec(["aac", "opus"], {
		numberOfChannels: 2,
	});
	return first === "aac" || first === "opus" ? first : null;
}

const AUDIO_CONTAINERS = ["audio/mp4", "audio/webm", "audio/ogg"];

/** Whether `<video>` plays this audio codec by itself, whatever MSE accepts. */
function decodesNatively(codecString: string | null): boolean {
	if (!codecString) {
		return false;
	}
	const probe = document.createElement("video");
	return AUDIO_CONTAINERS.some(
		(container) =>
			probe.canPlayType(`${container}; codecs="${codecString}"`) !== "",
	);
}

function bytesOf(source: AllowSharedBufferSource): Uint8Array {
	return ArrayBuffer.isView(source)
		? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
		: new Uint8Array(source);
}

/**
 * AAC whose speaker layout sits in a program_config_element (channel
 * configuration 0, as in many 7.1 encodes): `isTypeSupported` says yes, but
 * Chrome's MSE fails the first append and the film never starts. Its decoder
 * plays it, so such a track is re-encoded whenever it can be; copied only
 * where nothing else could play it, as other browsers may take it.
 */
async function copyRefused(
	track: InputAudioTrack,
	encoded: EncodedCodec | null,
): Promise<boolean> {
	if (track.codec !== "aac" || encoded === null) {
		return false;
	}
	const description = (await track.getDecoderConfig())?.description;
	return (
		description !== undefined &&
		aacChannelConfiguration(bytesOf(description)) === 0 &&
		(await track.canDecode())
	);
}

/**
 * How many channels this device plays out, as Web Audio reports it: 2 on a
 * phone, more on a computer wired to surround speakers. 2 when it can't tell.
 */
function outputChannelCount(): number {
	if (typeof AudioContext === "undefined") {
		return 2;
	}
	try {
		const context = new AudioContext();
		const channels = context.destination.maxChannelCount;
		void context.close().catch(() => undefined);
		return channels;
	} catch {
		return 2;
	}
}

/**
 * A phone or a tablet: a touch screen first, as the player's other touch
 * rules tell one (see `mobile.svelte.ts`). A lossy track decodes past full
 * scale wherever it was mastered hot, and a phone clips that where a computer's
 * mixer has the headroom, so a copied stereo dub crackled there although
 * nothing folds it.
 */
function onPhone(): boolean {
	return (
		typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches
	);
}

interface PlanContext {
	videoCodec: string;
	reason: TransmuxReason;
	copyable: MediaCodec[];
	encoded: EncodedCodec | null;
	/** What the device plays out, from `outputChannelCount`. */
	outputChannels: number;
	/** Every track goes through the limiter, from `onPhone`. */
	phone: boolean;
	/** Whether this browser's MSE takes the MIME type. */
	supports: (mime: string) => boolean;
}

/** The track decoded and re-encoded to stereo, when this browser can. */
async function convertedPlan(
	track: InputAudioTrack,
	context: PlanContext,
	fold: boolean,
): Promise<AudioPlan | null> {
	if (!(context.encoded && (await track.canDecode()))) {
		return null;
	}
	const mime = transmuxMime(
		context.videoCodec,
		ENCODED_CODEC_STRING[context.encoded],
	);
	if (!context.supports(mime)) {
		return null;
	}
	const native =
		!fold && decodesNatively(await track.getCodecParameterString());
	return { track, mime, copy: false, native };
}

async function planAudio(
	track: InputAudioTrack,
	context: PlanContext,
): Promise<AudioPlan | null> {
	const codecString = await track.getCodecParameterString();
	const copyMime = codecString
		? transmuxMime(context.videoCodec, codecString)
		: null;
	// A track that played silent is never trusted to play as is.
	const copy: AudioPlan | null =
		context.reason !== "silent" &&
		track.codec &&
		context.copyable.includes(track.codec) &&
		copyMime &&
		context.supports(copyMime)
			? { track, mime: copyMime, copy: true, native: true }
			: null;
	const refused = copy !== null && (await copyRefused(track, context.encoded));
	// Surround the browser would fold itself (see `foldsDown`) is folded here,
	// and on a phone every track is limited (see `onPhone`).
	const fold = foldsDown(
		await track.getNumberOfChannels(),
		context.outputChannels,
	);
	if (copy && !(fold || refused || context.phone)) {
		return copy;
	}
	// A track that can't be re-encoded is still copied, as the browser's own
	// fold (or a clipped peak) beats silence; a copy MSE refuses would only fail
	// the append.
	return (await convertedPlan(track, context, fold)) ?? (refused ? null : copy);
}

/** The plan to start on, and whether `<video>` alone would have played it. */
function startingTrack(
	audio: AudioPlan[],
	primaryId: number | undefined,
	preference: AudioPreference,
) {
	const primary = Math.max(
		0,
		audio.findIndex((plan) => plan.track.id === primaryId),
	);
	const wanted =
		preference.track !== null && audio[preference.track]
			? preference.track
			: preferredTrackIndex(
					audio.map((plan) => ({
						language: plan.track.languageCode,
						original: plan.track.disposition.original,
					})),
					preference.languages,
				);
	const active = wanted === -1 ? primary : wanted;
	// Browsers without a track switcher play the file's first or default track.
	const theirs = wanted === -1 || (active === primary && active === 0);
	return { active, native: audio[active].native && theirs };
}

export async function openPlan(
	input: Input,
	reason: TransmuxReason,
	preference: AudioPreference,
	kind: mse.MseKind,
): Promise<Opened | null> {
	const video = await input.getPrimaryVideoTrack();
	const videoCodec = await video?.getCodecParameterString();
	if (!(video && videoCodec)) {
		return null;
	}
	const context: PlanContext = {
		videoCodec,
		reason,
		copyable: new Mp4OutputFormat().getSupportedCodecs(),
		encoded: await encodableCodec(),
		outputChannels: outputChannelCount(),
		phone: onPhone(),
		supports: (mime) => kind.ctor.isTypeSupported(mime),
	};
	const plans = await Promise.all(
		(await input.getAudioTracks()).map((track) => planAudio(track, context)),
	);
	const audio = plans.filter((plan) => plan !== null);
	if (audio.length === 0) {
		return null;
	}
	const primary = await input.getPrimaryAudioTrack();
	const { active, native } = startingTrack(audio, primary?.id, preference);
	// Direct files need MSE for track selection when the native API is absent,
	// and always when the element can't open the container (Matroska in WebKit,
	// which stalls on it rather than failing).
	if (reason === "probe" && native && (await opensNatively(input))) {
		if (audio.length < 2) {
			return null;
		}
		if ("audioTracks" in document.createElement("video")) {
			return null;
		}
	}
	const duration = await input.computeDuration();
	return { video, audio, encoded: context.encoded, active, duration, kind };
}
