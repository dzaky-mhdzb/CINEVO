/**
 * Whether this page may read a stream's bytes itself, asked once per URL.
 *
 * The player reads a direct file's header for several things (its own
 * subtitles, its chapters, the in-browser audio fix, a volume boost). Most
 * debrid hosts send no CORS headers, so the browser refuses each read and logs
 * an error, and a stream behind a resolver (Torrentio's `/resolve/…`) has the
 * debrid service mint a fresh download link for every request. One shared
 * probe makes that one refused read and one link instead of one per reader.
 *
 * Any answer at all counts as readable: only CORS (or the network) makes the
 * fetch throw. A same-origin URL never needs asking.
 */
export type ProbeFetch = (url: URL, init: RequestInit) => Promise<Response>;

async function answers(fetchFn: ProbeFetch, url: URL): Promise<boolean> {
	let response: Response;
	try {
		response = await fetchFn(url, {
			headers: { Range: "bytes=0-0" },
			credentials: "omit",
		});
	} catch {
		return false;
	}
	// Only that it answered matters: leave the body unread.
	void response.body?.cancel().catch(() => undefined);
	return true;
}

export function createReadProbe(
	fetchFn: ProbeFetch = (url, init) => fetch(url, init),
) {
	const known = new Map<string, Promise<boolean>>();
	return (src: string, base: string): Promise<boolean> => {
		const url = new URL(src, base);
		if (url.origin === new URL(base).origin) {
			return Promise.resolve(true);
		}
		let answer = known.get(url.href);
		if (answer === undefined) {
			answer = answers(fetchFn, url);
			known.set(url.href, answer);
		}
		return answer;
	};
}

/** The page's own probe: one answer per URL for every reader. */
export const readableHere = createReadProbe();
