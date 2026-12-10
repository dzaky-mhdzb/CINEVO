import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prepareTransmux } from "./transmux-session.ts";

vi.mock("$app/paths", () => ({ resolve: (path: string) => `/${path}` }));

const source = vi.hoisted(() => ({
	tracks: [] as {
		id: number;
		languageCode: string;
		name: string;
		codec: string;
		disposition: { original: boolean };
		/** The track's AudioSpecificConfig. */
		config: Uint8Array;
		channels: number;
		getNumberOfChannels: () => Promise<number>;
		getCodecParameterString: () => Promise<string>;
		getDecoderConfig: () => Promise<{ description: Uint8Array }>;
		canDecode: () => Promise<boolean>;
	}[],
	/** What this browser can encode audio to, if anything. */
	encodable: "aac" as "aac" | null,
	dispose: vi.fn(),
	format: "mp4" as "mp4" | "matroska",
	// Each UrlSource the pipeline reads through: its URL and request options.
	read: [] as { url: string; init: RequestInit | undefined }[],
	/** How long the file's header takes to arrive, in ms. */
	headerDelay: 0,
}));
/** A 2160p release's AAC 7.1 config: AAC LC, 48 kHz, layout in a PCE. */
const PCE_7_1 = new Uint8Array([
	0x11, 0x80, 0x04, 0xc8, 0x09, 0x00, 0x01, 0x08, 0xc8, 0x00, 0x00, 0x00,
]);

const formats = vi.hoisted(() => ({
	MATROSKA: { name: "Matroska" },
	MP4: { name: "MP4" },
}));

vi.mock("@mediabunny/ac3", () => ({ registerAc3Decoder: vi.fn() }));
vi.mock("@mediabunny/dts", () => ({ registerDtsDecoder: vi.fn() }));
vi.mock("#lib/i18n/index.js", () => ({
	m: {
		player_audio_track_fallback: ({ number }: { number: number }) =>
			`Track ${number}`,
	},
}));
vi.mock("mediabunny", () => ({
	Input: class {
		getPrimaryVideoTrack = async () => {
			if (source.headerDelay > 0) {
				await new Promise((resolve) => setTimeout(resolve, source.headerDelay));
			}
			return { getCodecParameterString: async () => "avc1.42001e" };
		};
		getAudioTracks = async () => source.tracks;
		getPrimaryAudioTrack = async () => source.tracks[0];
		computeDuration = async () => 60;
		getFormat = async () =>
			source.format === "matroska" ? formats.MATROSKA : formats.MP4;
		dispose = source.dispose;
	},
	UrlSource: class {
		constructor(url: string, options?: { requestInit?: RequestInit }) {
			source.read.push({ url, init: options?.requestInit });
		}
	},
	EncodedPacketSink: class {},
	Mp4OutputFormat: class {
		getSupportedCodecs = () => ["aac"];
	},
	getFirstEncodableAudioCodec: async () => source.encodable,
	Conversion: class {},
	Output: class {},
	StreamTarget: class {},
	MATROSKA: formats.MATROSKA,
	MP4: formats.MP4,
}));

describe("direct-file audio selection", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		source.dispose.mockClear();
		source.format = "mp4";
		source.read = [];
		source.headerDelay = 0;
		vi.stubGlobal("location", {
			href: "https://cinevo.test/player",
			origin: "https://cinevo.test",
		});
		// The stream host lets the page read it (CORS).
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => ({ body: { cancel: async () => {} } })),
		);
		source.encodable = "aac";
		source.tracks = ["eng", "hin"].map((languageCode, id) => {
			const track: (typeof source.tracks)[number] = {
				id,
				languageCode,
				name: languageCode,
				codec: "aac",
				disposition: { original: false },
				// AAC LC, 48 kHz, stereo.
				config: new Uint8Array([0x11, 0x90]),
				channels: 2,
				getNumberOfChannels: async () => track.channels,
				getCodecParameterString: async () => "mp4a.40.2",
				getDecoderConfig: async () => ({ description: track.config }),
				canDecode: async () => true,
			};
			return track;
		});
		vi.stubGlobal("MediaSource", { isTypeSupported: () => true });
		vi.stubGlobal("document", {
			createElement: () => ({ canPlayType: () => "probably" }),
		});
	});

	afterEach(() => {
		vi.clearAllTimers();
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("exposes both playable tracks when the browser has no native selector", async () => {
		const session = await prepareTransmux(
			"https://example.test/multi.mp4",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.audioTracks.map((track) => track.language)).toEqual([
			"eng",
			"hin",
		]);
		expect(session?.converting).toBe(false);
		session?.dispose();
		expect(source.dispose).toHaveBeenCalledOnce();
	});

	it("reads a host that allows it directly, without cookies", async () => {
		const session = await prepareTransmux(
			"https://example.test/multi.mp4",
			"probe",
			{ languages: [], track: null },
		);
		expect(source.read).toEqual([
			{
				url: "https://example.test/multi.mp4",
				init: { credentials: "omit" },
			},
		]);
		session?.dispose();
	});

	it("leaves a host that refuses CORS to native playback, never through the server", async () => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () => {
				throw new TypeError("Failed to fetch");
			}),
		);
		const session = await prepareTransmux(
			"https://debrid.test/a b.mkv?token=x",
			"probe",
			{ languages: [], track: null },
		);
		expect(session).toBeNull();
		expect(source.read).toEqual([]);
	});

	it("waits for a debrid CDN that is slow to send a cold file", async () => {
		source.headerDelay = 20_000;
		const prepared = prepareTransmux(
			"https://example.test/multi.mp4",
			"probe",
			{ languages: [], track: null },
		);
		await vi.advanceTimersByTimeAsync(20_000);
		const session = await prepared;
		expect(session?.audioTracks).toHaveLength(2);
		session?.dispose();
	});

	it("gives up on a host that never sends the file", async () => {
		source.headerDelay = 120_000;
		const prepared = prepareTransmux(
			"https://example.test/multi.mp4",
			"probe",
			{ languages: [], track: null },
		);
		await vi.advanceTimersByTimeAsync(45_000);
		expect(await prepared).toBeNull();
		expect(source.dispose).toHaveBeenCalledOnce();
	});

	it("keeps a playable single-track file on native playback", async () => {
		source.tracks = source.tracks.slice(0, 1);
		expect(
			await prepareTransmux("https://example.test/single.mp4", "probe", {
				languages: [],
				track: null,
			}),
		).toBeNull();
		expect(source.dispose).toHaveBeenCalledOnce();
	});

	it("takes over a single-track Matroska file the browser can't open", async () => {
		source.tracks = source.tracks.slice(0, 1);
		source.format = "matroska";
		vi.stubGlobal("document", {
			createElement: () => ({
				canPlayType: (type: string) =>
					type.includes("matroska") ? "" : "probably",
			}),
		});
		const session = await prepareTransmux(
			"https://example.test/single.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.audioTracks).toHaveLength(1);
		session?.dispose();
	});

	it("takes over a Matroska file on an iPhone, through ManagedMediaSource", async () => {
		source.tracks = source.tracks.slice(0, 1);
		source.format = "matroska";
		const isTypeSupported = vi.fn(() => true);
		vi.stubGlobal("MediaSource", undefined);
		vi.stubGlobal("ManagedMediaSource", { isTypeSupported });
		vi.stubGlobal("document", {
			createElement: () => ({
				canPlayType: (type: string) =>
					type.includes("matroska") ? "" : "probably",
			}),
		});
		const session = await prepareTransmux(
			"https://example.test/single.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.audioTracks).toHaveLength(1);
		expect(isTypeSupported).toHaveBeenCalled();
		session?.dispose();
	});

	it("gives up where the browser has no MSE of either kind", async () => {
		source.format = "matroska";
		vi.stubGlobal("MediaSource", undefined);
		expect(
			await prepareTransmux("https://example.test/single.mkv", "probe", {
				languages: [],
				track: null,
			}),
		).toBeNull();
		expect(source.read).toEqual([]);
	});

	it("leaves a single-track Matroska file to a browser that opens it", async () => {
		source.tracks = source.tracks.slice(0, 1);
		source.format = "matroska";
		expect(
			await prepareTransmux("https://example.test/single.mkv", "probe", {
				languages: [],
				track: null,
			}),
		).toBeNull();
	});

	it("keeps native playback when the browser provides track selection", async () => {
		vi.stubGlobal("document", {
			createElement: () => ({ audioTracks: [], canPlayType: () => "probably" }),
		});
		expect(
			await prepareTransmux("https://example.test/multi.mp4", "probe", {
				languages: [],
				track: null,
			}),
		).toBeNull();
	});

	it("re-encodes AAC whose layout is in a program config element", async () => {
		// 7.1 with channel configuration 0: Chrome's MSE fails the append.
		source.tracks[0].config = PCE_7_1;
		const session = await prepareTransmux(
			"https://example.test/multi.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.audioTracks).toHaveLength(2);
		expect(session?.converting).toBe(true);
		session?.dispose();
	});

	it("still copies that AAC where nothing could re-encode it", async () => {
		source.tracks[0].config = PCE_7_1;
		source.encodable = null;
		const session = await prepareTransmux(
			"https://example.test/multi.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.audioTracks).toHaveLength(2);
		expect(session?.converting).toBe(false);
		session?.dispose();
	});

	it("folds surround down itself on a device that plays out stereo", async () => {
		// Copied, Chrome would fold this 5.1 AAC to stereo with no headroom.
		source.tracks[0].channels = 6;
		const session = await prepareTransmux(
			"https://example.test/multi.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.activeAudioTrack).toBe(0);
		expect(session?.converting).toBe(true);
		session?.dispose();
	});

	it("takes over a single-track surround file the browser would fold", async () => {
		source.tracks = source.tracks.slice(0, 1);
		source.tracks[0].channels = 6;
		const session = await prepareTransmux(
			"https://example.test/single.mp4",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.converting).toBe(true);
		session?.dispose();
	});

	it("keeps surround for speakers that play it", async () => {
		source.tracks[0].channels = 6;
		const close = vi.fn(async () => {});
		vi.stubGlobal(
			"AudioContext",
			class {
				destination = { maxChannelCount: 6 };
				close = close;
			},
		);
		const session = await prepareTransmux(
			"https://example.test/multi.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.converting).toBe(false);
		expect(close).toHaveBeenCalledOnce();
		session?.dispose();
	});

	it("still copies surround where nothing could re-encode it", async () => {
		source.tracks[0].channels = 6;
		source.encodable = null;
		const session = await prepareTransmux(
			"https://example.test/multi.mkv",
			"probe",
			{ languages: [], track: null },
		);
		expect(session?.converting).toBe(false);
		session?.dispose();
	});

	describe("on a phone", () => {
		beforeEach(() => {
			vi.stubGlobal("matchMedia", (query: string) => ({
				matches: query === "(pointer: coarse)",
			}));
		});

		// Copied, a stereo dub mastered hot decodes past full scale, and the
		// phone clips it.
		it.each([0, 1])(
			"re-encodes stereo track %i too, so it is limited",
			async (track) => {
				const session = await prepareTransmux(
					"https://example.test/multi.mkv",
					"probe",
					{ languages: [], track },
				);
				expect(session?.activeAudioTrack).toBe(track);
				expect(session?.converting).toBe(true);
				session?.dispose();
			},
		);

		it("still copies a track where nothing could re-encode it", async () => {
			source.encodable = null;
			const session = await prepareTransmux(
				"https://example.test/multi.mkv",
				"probe",
				{ languages: [], track: null },
			);
			expect(session?.audioTracks).toHaveLength(2);
			expect(session?.converting).toBe(false);
			session?.dispose();
		});

		it("leaves a playable single-track file to native playback", async () => {
			source.tracks = source.tracks.slice(0, 1);
			expect(
				await prepareTransmux("https://example.test/single.mp4", "probe", {
					languages: [],
					track: null,
				}),
			).toBeNull();
		});
	});

	it("starts the fallback on the preferred language", async () => {
		const session = await prepareTransmux(
			"https://example.test/multi.mp4",
			"probe",
			{ languages: ["hi"], track: null },
		);
		expect(session?.activeAudioTrack).toBe(1);
		session?.dispose();
	});

	it("starts on the track the file flags as original", async () => {
		source.tracks[1].disposition.original = true;
		const session = await prepareTransmux(
			"https://example.test/multi.mkv",
			"probe",
			{ languages: ["original", "en"], track: null },
		);
		expect(session?.activeAudioTrack).toBe(1);
		expect(session?.audioTracks[1].original).toBe(true);
		session?.dispose();
	});
});
