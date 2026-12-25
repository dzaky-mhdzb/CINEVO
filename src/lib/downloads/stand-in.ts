/**
 * Telling a film from the clip an addon plays instead of it. AIOStreams
 * answers a source it can't serve (not on the debrid service yet, a rate
 * limit, an expired account) with a redirect to a short video that says so,
 * and a status that says all is well. Watched, that explains itself; saved, it
 * is a "finished download" of a 20 KB error.
 */

/** The clips AIOStreams ships in its `/static` folder. */
const KNOWN_CLIP =
	/\/static\/(?:\d{3}|download_failed|downloading|unavailable_for_legal_reasons|store_limit_exceeded|content_proxy_limit_reached|no_matching_file|payment_required)\.mp4$/i;

/** No film or episode is this small as an MP4; the clips are 15 to 32 KB. */
const SMALLEST_VIDEO = 1024 * 1024;
/** Less than this share of the size the addon named is another file. */
const SMALLEST_SHARE = 0.02;

export function isStandInClip(source: {
	/** Where the request ended up, after redirects. */
	url: string;
	contentType: string | null;
	totalBytes: number | null;
	/** The size the addon gave for the source. */
	expectedBytes?: number | null;
}): boolean {
	const { url, contentType, totalBytes, expectedBytes } = source;
	if (URL.canParse(url) && KNOWN_CLIP.test(new URL(url).pathname)) {
		return true;
	}
	if (totalBytes === null) {
		return false;
	}
	return (
		(totalBytes < SMALLEST_VIDEO && /^video\/mp4\b/i.test(contentType ?? "")) ||
		(Boolean(expectedBytes) &&
			totalBytes < Number(expectedBytes) * SMALLEST_SHARE)
	);
}
