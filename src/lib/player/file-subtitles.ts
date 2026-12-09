import { proxiedUrl } from "#lib/downloads/files.js";
import { rangeReader, readMkvTracks } from "./chapters.ts";
import { directSource } from "./direct-source.ts";
import { type MkvTextTrack, parseMkvTextTracks } from "./mkv-text.ts";

/**
 * A direct Matroska file's own text subtitle tracks, read from its header: a
 * few small `Range` reads, never the media. Read from wherever `directSource`
 * says (the host, or the CDN a resolver link lands on), else through the
 * server's same-origin pass-through, which costs those same few kilobytes.
 * The cues themselves arrive only once the in-browser fix reads the film.
 */
export async function fileTextTracks(
	src: string,
	signal: AbortSignal,
): Promise<MkvTextTrack[]> {
	const source = await directSource.source(src, location.href);
	let found = await readMkvTracks(
		rangeReader(source.url, signal, source.proxied ? "same-origin" : "omit"),
	);
	if (
		found === "unreadable" &&
		!source.proxied &&
		!signal.aborted &&
		new URL(src, location.href).origin !== location.origin
	) {
		found = await readMkvTracks(
			rangeReader(proxiedUrl(src), signal, "same-origin"),
		);
	}
	return found && found !== "unreadable"
		? parseMkvTextTracks(found.bytes, found.start, found.end)
		: [];
}
