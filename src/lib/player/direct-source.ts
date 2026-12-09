import { proxiedUrl } from "#lib/downloads/files.js";
import { resolve } from "$app/paths";
import { readableHere } from "./read-probe.ts";

/**
 * Where the player reads a stream's bytes (the in-browser audio fix, a file's
 * own subtitles), cheapest first:
 *
 * 1. the URL itself, when its host lets this page read it (CORS);
 * 2. the CDN a resolver link lands on: Torrentio's `/resolve/…` reaches
 *    TorBox's CDN, which lets this page in, through TorBox's API, which sends
 *    no CORS headers, so the browser can't follow the chain itself. The server
 *    follows it once (`/api/downloads/resolve`) and the bytes then come
 *    straight from the CDN;
 * 3. the server's pass-through (`/api/downloads/proxy`), which carries the
 *    whole film over the server's own bandwidth: the last resort.
 */
export interface StreamSource {
	url: string;
	/** Through the pass-through: same-origin, signed-in. */
	proxied: boolean;
}

type Readable = (src: string, base: string) => Promise<boolean>;
/** The URL `src`'s redirect chain ends on, or `null`. */
type Landing = (src: string) => Promise<string | null>;

export function createDirectSource(deps: {
	readable: Readable;
	landing: Landing;
}) {
	const known = new Map<string, Promise<StreamSource>>();

	async function find(src: string, base: string): Promise<StreamSource> {
		if (await deps.readable(src, base)) {
			return { url: src, proxied: false };
		}
		const href = new URL(src, base).href;
		const landed = await deps.landing(href).catch(() => null);
		if (landed && landed !== href && (await deps.readable(landed, base))) {
			return { url: landed, proxied: false };
		}
		return { url: proxiedUrl(src), proxied: true };
	}

	return {
		/** Asked once per URL, shared by every reader. */
		source(src: string, base: string): Promise<StreamSource> {
			let answer = known.get(src);
			if (answer === undefined) {
				answer = find(src, base);
				known.set(src, answer);
			}
			return answer;
		},
		/**
		 * Asked again, after the URL handed out stopped answering: a CDN link
		 * minted for this film expires, and the resolver mints a fresh one.
		 */
		refresh(src: string, base: string): Promise<StreamSource> {
			const answer = find(src, base);
			known.set(src, answer);
			return answer;
		},
	};
}

/** What a CDN answers once the link it minted for the film has expired. */
const EXPIRED = new Set([401, 403, 404, 410]);

type Fetcher = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

/**
 * A long read's fetch (the in-browser audio fix's), from `first` and from a
 * freshly minted link once a direct one stops answering mid-film. The
 * pass-through is signed-in only; a stream host gets no cookies.
 */
export function sourceFetch(options: {
	src: string;
	first: StreamSource;
	fetchFn: Fetcher;
	/** False while probing: a link that fails then is dead, not expired. */
	retry: { live: boolean };
	sources?: Pick<ReturnType<typeof createDirectSource>, "refresh">;
}): typeof fetch {
	const { src, fetchFn, retry, sources = directSource } = options;
	let current = options.first;
	let refreshing: Promise<StreamSource> | null = null;
	const read = (source: StreamSource, init?: RequestInit) =>
		fetchFn(source.url, {
			...init,
			credentials: source.proxied ? "same-origin" : "omit",
		});
	return (async (_input: RequestInfo | URL, init?: RequestInit) => {
		const used = current;
		const response = await read(used, init);
		if (used.proxied || !retry.live || !EXPIRED.has(response.status)) {
			return response;
		}
		void response.body?.cancel().catch(() => undefined);
		// Several reads run at once: they share one new link.
		if (current === used) {
			refreshing ??= sources.refresh(src, location.href).finally(() => {
				refreshing = null;
			});
			current = await refreshing;
		}
		return await read(current, init);
	}) as typeof fetch;
}

async function landing(src: string): Promise<string | null> {
	const response = await fetch(
		`${resolve("api/downloads/resolve")}?url=${encodeURIComponent(src)}`,
		{ credentials: "same-origin" },
	);
	if (!response.ok) {
		return null;
	}
	const body = (await response.json()) as { url?: unknown };
	return typeof body.url === "string" ? body.url : null;
}

/** The page's own: one answer per stream for every reader. */
export const directSource = createDirectSource({
	readable: readableHere,
	landing,
});
