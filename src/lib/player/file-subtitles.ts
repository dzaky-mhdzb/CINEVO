import { rangeReader, readMkvTracks } from "./chapters.ts";
import { directSource } from "./direct-source.ts";
import { type MkvTextTrack, parseMkvTextTracks } from "./mkv-text.ts";

/**
 * A direct Matroska file's own text subtitle tracks, read from its header: a
 * few small `Range` reads, never the media. Read from wherever `directSource`
 * says (the host, or the CDN a resolver link lands on); none when this page
 * can't read the file, as the in-browser fix that shows their cues can't
 * either.
 */
export async function fileTextTracks(
	src: string,
	signal: AbortSignal,
): Promise<MkvTextTrack[]> {
	const source = await directSource.source(src, location.href);
	if (!source) {
		return [];
	}
	const found = await readMkvTracks(rangeReader(source.url, signal, "omit"));
	return found && found !== "unreadable"
		? parseMkvTextTracks(found.bytes, found.start, found.end)
		: [];
}
