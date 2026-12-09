import { describe, expect, it, vi } from "vitest";
import { GET } from "./+server.ts";

// The route connects through `pinnedFetch` (never `event.fetch`); swap its
// transport so no test touches the network. `safeFetch`'s own checks stay real.
const transport = vi.hoisted(() => ({ current: null as typeof fetch | null }));
vi.mock("#lib/server/safe-fetch.js", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("#lib/server/safe-fetch.js")>();
	return {
		...actual,
		pinnedFetch: ((...args: Parameters<typeof fetch>) =>
			(transport.current as typeof fetch)(...args)) as typeof fetch,
	};
});

const logger = { warn: vi.fn() };

const RESOLVER = "http://93.184.216.34/resolve/torbox/key/film.mkv";
const API = "http://93.184.216.35/v1/api/torrents/requestdl";
const CDN = "http://93.184.216.36/dl/token/film.mkv";

function call(
	target: string | null,
	options: { session?: boolean; fetch?: typeof fetch } = {},
) {
	const url = new URL("http://localhost/api/downloads/resolve");
	if (target !== null) {
		url.searchParams.set("url", target);
	}
	transport.current = options.fetch ?? (vi.fn() as unknown as typeof fetch);
	return Promise.resolve(
		GET({
			url,
			request: new Request(url),
			locals: {
				session: options.session === false ? null : { user: {} },
				services: { get: () => logger },
			},
		} as unknown as Parameters<typeof GET>[0]),
	);
}

async function status(promise: unknown): Promise<number> {
	try {
		await promise;
	} catch (thrown) {
		return (thrown as { status: number }).status;
	}
	return 200;
}

/** A chain of hops: each URL redirects to the next, the last answers 206. */
function chain(...hops: string[]) {
	return vi.fn(async (input: string | URL | Request) => {
		const at = hops.indexOf(String(input));
		const next = hops[at + 1];
		return next
			? new Response(null, { status: 302, headers: { location: next } })
			: new Response("x", { status: 206 });
	});
}

describe("GET /api/downloads/resolve", () => {
	it("requires a session", async () => {
		expect(await status(call(RESOLVER, { session: false }))).toBe(401);
	});

	it("requires an http(s) source", async () => {
		expect(await status(call(null))).toBe(400);
		expect(await status(call("file:///etc/passwd"))).toBe(400);
	});

	it("names the URL the redirect chain lands on", async () => {
		const upstream = chain(RESOLVER, API, CDN);
		const response = await call(RESOLVER, {
			fetch: upstream as unknown as typeof fetch,
		});
		expect(await response.json()).toEqual({ url: CDN });
		expect(response.headers.get("cache-control")).toBe("no-store");
		expect(upstream).toHaveBeenCalledTimes(3);
		const init = upstream.mock.calls[0] as unknown as [string, RequestInit];
		expect(new Headers(init[1].headers).get("range")).toBe("bytes=0-0");
	});

	it("refuses a chain that leads to a private address", async () => {
		const upstream = chain(RESOLVER, "http://127.0.0.1/admin");
		expect(
			await status(
				call(RESOLVER, { fetch: upstream as unknown as typeof fetch }),
			),
		).toBe(502);
		expect(upstream).toHaveBeenCalledOnce();
	});

	it("refuses a landing that does not serve the file", async () => {
		const upstream = vi.fn(async () => new Response("gone", { status: 404 }));
		expect(
			await status(
				call(RESOLVER, { fetch: upstream as unknown as typeof fetch }),
			),
		).toBe(502);
	});

	it("keeps the upstream error out of the response", async () => {
		const upstream = vi.fn(() =>
			Promise.reject(new Error("connect ECONNREFUSED 10.0.0.5:8080")),
		);
		let message = "";
		try {
			await call(RESOLVER, { fetch: upstream as unknown as typeof fetch });
		} catch (thrown) {
			message = (thrown as { body: { message: string } }).body.message;
		}
		expect(message).toBe("The source refused.");
		expect(logger.warn).toHaveBeenCalled();
	});
});
