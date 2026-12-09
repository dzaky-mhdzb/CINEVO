import { error, json } from "@sveltejs/kit";
import { httpUrlOrNull } from "#lib/core/url.js";
import { m } from "#lib/i18n/index.js";
import { pinnedFetch, safeFetchFollowed } from "#lib/server/safe-fetch.js";
import { LOGGER } from "#lib/services/index.js";
import type { RequestHandler } from "./$types";

/** A resolver that never answers must not hold the player's fallback back. */
const RESOLVE_TIMEOUT_MS = 15_000;

/**
 * Where a stream link ends up, for the player to read the file there itself.
 * A resolver link (Torrentio's `/resolve/…`) reaches the debrid CDN through a
 * hop that sends no CORS headers (TorBox's API), so the browser can't follow
 * it to read the bytes, although the CDN it lands on lets this page in. One
 * small request here (a 1-byte range, body dropped) finds that CDN URL; the
 * film then streams to the viewer straight from the CDN instead of through
 * `/api/downloads/proxy`.
 *
 * Signed-in only, SSRF-guarded on every hop like the relay. Answers JSON, never
 * the bytes.
 */
export const GET: RequestHandler = async ({ url, request, locals }) => {
	if (!locals.session) {
		error(401, m.error_download_sign_in());
	}
	const target = httpUrlOrNull(url.searchParams.get("url"));
	if (!target) {
		error(400, m.error_download_source_url());
	}
	let followed: Awaited<ReturnType<typeof safeFetchFollowed>>;
	try {
		followed = await safeFetchFollowed(
			target,
			pinnedFetch,
			{
				headers: { range: "bytes=0-0" },
				signal: AbortSignal.any([
					request.signal,
					AbortSignal.timeout(RESOLVE_TIMEOUT_MS),
				]),
			},
			{ allowHttp: true, maxRedirects: 6 },
		);
	} catch (cause) {
		locals.services.get(LOGGER).warn("stream resolve failed", {
			origin: new URL(target).origin,
			error: cause instanceof Error ? cause.message : String(cause),
		});
		error(502, m.error_download_source_refused());
	}
	await followed.response.body?.cancel().catch(() => undefined);
	if (!followed.response.ok) {
		error(502, m.error_download_source_refused());
	}
	return json(
		{ url: followed.url },
		{ headers: { "cache-control": "no-store" } },
	);
};
