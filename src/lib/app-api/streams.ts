import {
	type ResolvedStream,
	streamKind,
	streamMeta,
} from "#lib/watch/stream-format.js";

/** A source as the Android app lists, plays and downloads it. */
export interface AppStream {
	url: string;
	title: string;
	addonName: string;
	quality: string | null;
	source: string | null;
	videoCodec: string | null;
	audioCodec: string | null;
	hdr: string | null;
	languages: string[];
	/** As shown: the addon's exact size, else the one in its label. */
	size: string | null;
	/** The file's exact size when the addon gives it. */
	sizeBytes: number | null;
	filename: string | null;
	infoHash: string | null;
	bingeGroup: string | null;
	headers: Record<string, string>;
	/** False while the addon's debrid service still has to fetch the file. */
	ready: boolean;
	/** Looks like another title or episode: to try and to list last. */
	doubtful: boolean;
}

/**
 * The streams a native player can open: ones with a link. Torrents and the
 * notices addons send as entries without one ("releases in 12 days") are left
 * out. Ready ones first, the addons' own order kept otherwise.
 */
export function appStreams(streams: readonly ResolvedStream[]): AppStream[] {
	const playable = streams.flatMap((stream): AppStream[] => {
		if (!stream.url || streamKind(stream) !== "direct") {
			return [];
		}
		const meta = streamMeta(stream);
		return [
			{
				url: stream.url,
				title: meta.title,
				addonName: stream.addonName,
				quality: meta.quality,
				source: meta.source,
				videoCodec: meta.videoCodec,
				audioCodec: meta.audioCodec,
				hdr: meta.hdr,
				languages: meta.languages,
				size: meta.size,
				sizeBytes: stream.fileSize,
				filename: stream.filename,
				infoHash: stream.infoHash,
				bingeGroup: stream.bingeGroup,
				headers: stream.requestHeaders ?? {},
				ready: !(stream.uncached || stream.debridDownload),
				doubtful: stream.doubtful === true,
			},
		];
	});
	return [
		...playable.filter((stream) => stream.ready),
		...playable.filter((stream) => !stream.ready),
	];
}
