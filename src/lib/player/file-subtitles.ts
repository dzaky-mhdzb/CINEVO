import { proxiedUrl } from "#lib/downloads/files.js";
import { rangeReader, readMkvTracks } from "./chapters.ts";
import { type MkvTextTrack, parseMkvTextTracks } from "./mkv-text.ts";
import { readableHere } from "./read-probe.ts";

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
	// A host the shared probe already found closed is read through the
	// pass-through at once, without a refused read of its own first.
	let found = (await readableHere(src, location.href))
		? await readMkvTracks(rangeReader(src, signal))
		: ("unreadable" as const);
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
