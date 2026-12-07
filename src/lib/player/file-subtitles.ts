import { proxiedUrl } from "#lib/downloads/files.js";
import { rangeReader, readMkvTracks } from "./chapters.ts";
import { type MkvTextTrack, parseMkvTextTracks } from "./mkv-text.ts";

/**
 * A direct Matroska file's own text subtitle tracks, read from its header: a
 * few small `Range` reads, never the media. A host that won't let this page
 * read it (no CORS, as most debrid hosts) is read through the server's
 * same-origin pass-through instead, which costs those same few kilobytes.
 * The cues themselves arrive only once the in-browser fix reads the film.
 */
export async function fileTextTracks(
	src: string,
	signal: AbortSignal,
): Promise<MkvTextTrack[]> {
	let found = await readMkvTracks(rangeReader(src, signal));
	if (
		found === "unreadable" &&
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
