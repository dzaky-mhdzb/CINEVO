import { describe, expect, it, vi } from "vitest";
import { createReadProbe, type ProbeFetch } from "./read-probe.ts";

const PAGE = "https://cinevo.my.id/player/movie/tt1";

describe("createReadProbe", () => {
	it("never asks about a same-origin file", async () => {
		const fetchFn = vi.fn<ProbeFetch>();
		const readable = createReadProbe(fetchFn);
		expect(await readable("/api/downloads/local/1/film.mkv", PAGE)).toBe(true);
		expect(fetchFn).not.toHaveBeenCalled();
	});

	it("asks a host once, whoever asks and however often", async () => {
		const fetchFn = vi.fn<ProbeFetch>(
			async () => new Response("x", { status: 206 }),
		);
		const readable = createReadProbe(fetchFn);
		const src = "https://cdn.example/film.mkv";
		const answers = await Promise.all([
			readable(src, PAGE),
			readable(src, PAGE),
			readable(src, PAGE),
		]);
		expect(answers).toEqual([true, true, true]);
		expect(await readable(src, PAGE)).toBe(true);
		expect(fetchFn).toHaveBeenCalledTimes(1);
		const [, init] = fetchFn.mock.calls[0] ?? [];
		expect(init).toMatchObject({
			headers: { Range: "bytes=0-0" },
			credentials: "omit",
		});
	});

	it("remembers a host that refused (CORS), without asking again", async () => {
		const fetchFn = vi.fn<ProbeFetch>(async () => {
			throw new TypeError("Failed to fetch");
		});
		const readable = createReadProbe(fetchFn);
		const src = "https://torrentio.example/resolve/torbox/x/film.mkv";
		expect(await readable(src, PAGE)).toBe(false);
		expect(await readable(src, PAGE)).toBe(false);
		expect(fetchFn).toHaveBeenCalledTimes(1);
	});

	it("counts any answer as readable: only CORS or the network throws", async () => {
		const readable = createReadProbe(
			async () => new Response("gone", { status: 404 }),
		);
		expect(await readable("https://cdn.example/missing.mkv", PAGE)).toBe(true);
	});
});
