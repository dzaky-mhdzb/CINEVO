import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDirectSource, sourceFetch } from "./direct-source.ts";

vi.mock("$app/paths", () => ({ resolve: (path: string) => `/${path}` }));

const PAGE = "https://cinevo.my.id/player/series/tt1";
const RESOLVER = "https://torrentio.example/resolve/torbox/key/hash/1/film.mkv";
const CDN = "https://nexus-1.cdn.example/dl/token/film.mkv";
const PROXIED = `/api/downloads/proxy?url=${encodeURIComponent(RESOLVER)}`;

function sources(options: {
	readable: (url: string) => boolean;
	landing?: (src: string) => Promise<string | null>;
}) {
	const readable = vi.fn(async (url: string) => options.readable(url));
	const landing = vi.fn(options.landing ?? (async () => CDN));
	return {
		readable,
		landing,
		direct: createDirectSource({ readable, landing }),
	};
}

describe("createDirectSource", () => {
	it("reads a host that lets the page in itself, without resolving", async () => {
		const { direct, landing } = sources({ readable: () => true });
		expect(await direct.source(RESOLVER, PAGE)).toEqual({
			url: RESOLVER,
			proxied: false,
		});
		expect(landing).not.toHaveBeenCalled();
	});

	it("reads the CDN a closed resolver link lands on", async () => {
		const { direct, landing } = sources({ readable: (url) => url === CDN });
		expect(await direct.source(RESOLVER, PAGE)).toEqual({
			url: CDN,
			proxied: false,
		});
		expect(landing).toHaveBeenCalledWith(RESOLVER);
	});

	it("falls back to the pass-through when the landing is closed too", async () => {
		const { direct } = sources({ readable: () => false });
		expect(await direct.source(RESOLVER, PAGE)).toEqual({
			url: PROXIED,
			proxied: true,
		});
	});

	it("falls back to the pass-through when resolving fails", async () => {
		const { direct } = sources({
			readable: (url) => url === CDN,
			landing: async () => {
				throw new TypeError("Failed to fetch");
			},
		});
		expect((await direct.source(RESOLVER, PAGE)).proxied).toBe(true);
	});

	it("does not count a chain that ends where it began as a landing", async () => {
		const { direct } = sources({
			readable: () => false,
			landing: async (src) => src,
		});
		expect((await direct.source(RESOLVER, PAGE)).proxied).toBe(true);
	});

	it("resolves a stream once, whoever asks", async () => {
		const { direct, landing } = sources({ readable: (url) => url === CDN });
		await Promise.all([
			direct.source(RESOLVER, PAGE),
			direct.source(RESOLVER, PAGE),
		]);
		await direct.source(RESOLVER, PAGE);
		expect(landing).toHaveBeenCalledOnce();
	});

	it("mints a fresh landing on refresh and hands it out from then on", async () => {
		let minted = 0;
		const { direct } = sources({
			readable: (url) => url.startsWith("https://nexus"),
			landing: async () => `https://nexus-${++minted}.cdn.example/film.mkv`,
		});
		expect((await direct.source(RESOLVER, PAGE)).url).toBe(
			"https://nexus-1.cdn.example/film.mkv",
		);
		expect((await direct.refresh(RESOLVER, PAGE)).url).toBe(
			"https://nexus-2.cdn.example/film.mkv",
		);
		expect((await direct.source(RESOLVER, PAGE)).url).toBe(
			"https://nexus-2.cdn.example/film.mkv",
		);
	});
});

describe("sourceFetch", () => {
	const OLD = { url: "https://cdn.test/old/film.mkv", proxied: false };
	const NEW = { url: "https://cdn.test/new/film.mkv", proxied: false };
	const PROXY = { url: "/api/downloads/proxy?url=x", proxied: true };

	beforeEach(() => {
		vi.stubGlobal("location", { href: PAGE });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	/** A fetch answering 206, or the status given for a URL. */
	function answers(statuses: Record<string, number> = {}) {
		return vi.fn(
			async (input: RequestInfo | URL, _init?: RequestInit) =>
				new Response("x", { status: statuses[String(input)] ?? 206 }),
		);
	}

	it("reads from the source it was given, without cookies", async () => {
		const fetchFn = answers();
		const read = sourceFetch({
			src: RESOLVER,
			first: OLD,
			fetchFn,
			retry: { live: true },
		});
		const response = await read(RESOLVER, {
			headers: { Range: "bytes=0-9" },
		});
		expect(response.status).toBe(206);
		expect(fetchFn).toHaveBeenCalledWith(OLD.url, {
			headers: { Range: "bytes=0-9" },
			credentials: "omit",
		});
	});

	it("mints a fresh link once one expires mid-film, and keeps it", async () => {
		const fetchFn = answers({ [OLD.url]: 403 });
		const refresh = vi.fn(async () => NEW);
		const read = sourceFetch({
			src: RESOLVER,
			first: OLD,
			fetchFn,
			retry: { live: true },
			sources: { refresh },
		});
		const both = await Promise.all([read(RESOLVER), read(RESOLVER)]);
		expect(both.map((response) => response.status)).toEqual([206, 206]);
		expect(refresh).toHaveBeenCalledOnce();
		expect(refresh).toHaveBeenCalledWith(RESOLVER, PAGE);
		await read(RESOLVER);
		expect(fetchFn).toHaveBeenLastCalledWith(NEW.url, { credentials: "omit" });
	});

	it("falls back to the pass-through, with cookies, when no fresh link is readable", async () => {
		const fetchFn = answers({ [OLD.url]: 410 });
		const read = sourceFetch({
			src: RESOLVER,
			first: OLD,
			fetchFn,
			retry: { live: true },
			sources: { refresh: async () => PROXY },
		});
		await read(RESOLVER);
		expect(fetchFn).toHaveBeenLastCalledWith(PROXY.url, {
			credentials: "same-origin",
		});
	});

	it("leaves a failure while probing, or through the pass-through, alone", async () => {
		const refresh = vi.fn(async () => NEW);
		const probing = sourceFetch({
			src: RESOLVER,
			first: OLD,
			fetchFn: answers({ [OLD.url]: 403 }),
			retry: { live: false },
			sources: { refresh },
		});
		expect((await probing(RESOLVER)).status).toBe(403);
		const relayed = sourceFetch({
			src: RESOLVER,
			first: PROXY,
			fetchFn: answers({ [PROXY.url]: 403 }),
			retry: { live: true },
			sources: { refresh },
		});
		expect((await relayed(RESOLVER)).status).toBe(403);
		expect(refresh).not.toHaveBeenCalled();
	});
});
