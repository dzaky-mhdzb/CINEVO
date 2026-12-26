import {
	EncodedAudioPacketSource,
	type EncodedPacket,
	Output,
	type OutputFormat,
	type Target,
} from "mediabunny";

/**
 * Matroska rounds every packet's time to the millisecond. A copied AAC track
 * then reaches MSE with packets said to last 1008 or 1056 samples when each
 * holds 1024, and Chrome trims or pads the sound at every such join: a crackle
 * all through the film. The copied packets are put back on the track's own
 * sample clock, which the rounding hid.
 */

/** Samples in one packet, by codec. */
const PACKET_FRAMES: Record<string, readonly number[]> = {
	aac: [1024, 2048, 960, 1920],
	mp3: [1152, 576],
	ac3: [1536],
	eac3: [1536, 768, 512, 256],
};

/** How far a rounded duration may sit from the real one, in seconds. */
const DURATION_SLACK = 0.0015;

function packetFrames(
	codec: string,
	sampleRate: number,
	duration: number,
): number | null {
	let best: number | null = null;
	let distance = DURATION_SLACK;
	for (const frames of PACKET_FRAMES[codec] ?? []) {
		const off = Math.abs(frames / sampleRate - duration);
		if (off < distance) {
			best = frames;
			distance = off;
		}
	}
	return best;
}

/**
 * The time each packet really starts at, given its rounded one. A packet half
 * a packet or more off the clock is a real gap (or overlap) in the file: the
 * clock starts again from there.
 */
export function steadyClock(
	codec: string,
	sampleRate: number,
): (packet: { timestamp: number; duration: number }) => number {
	let frames: number | null = null;
	/** Where the next packet belongs, in samples. */
	let next: number | null = null;
	return ({ timestamp, duration }) => {
		frames ??= packetFrames(codec, sampleRate, duration);
		if (frames === null) {
			return timestamp;
		}
		const said = timestamp * sampleRate;
		const at: number =
			next !== null && Math.abs(said - next) < frames / 2
				? next
				: Math.round(said);
		next = at + frames;
		return at / sampleRate;
	};
}

/** An `Output` whose copied audio runs on the track's own sample clock. */
export class SteadyAudioOutput<
	F extends OutputFormat,
	T extends Target,
> extends Output<F, T> {
	override addAudioTrack(
		...[source, metadata]: Parameters<Output<F, T>["addAudioTrack"]>
	) {
		if (source instanceof EncodedAudioPacketSource) {
			steady(source);
		}
		return super.addAudioTrack(source, metadata);
	}
}

function steady(source: EncodedAudioPacketSource) {
	const add = source.add.bind(source);
	let clock: ReturnType<typeof steadyClock> | null = null;
	source.add = (packet: EncodedPacket, meta) => {
		const config = meta?.decoderConfig;
		if (clock === null && config) {
			clock = steadyClock(codecOf(config.codec), config.sampleRate);
		}
		return add(
			clock ? packet.clone({ timestamp: clock(packet) }) : packet,
			meta,
		);
	};
}

/** The codec family of a WebCodecs codec string. */
function codecOf(codecString: string): string {
	if (codecString === "mp3" || /^mp4a\.(69|6b)$/i.test(codecString)) {
		return "mp3";
	}
	if (codecString.startsWith("mp4a.")) {
		return "aac";
	}
	return codecString === "ec-3" ? "eac3" : codecString.replace("-", "");
}
