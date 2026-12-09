import { describe, expect, it, vi } from "vitest";
import { mediaSourceKind, streamingPaused, watchManaged } from "./mse.ts";

const Classic = class {} as unknown as typeof MediaSource;
const Managed = class {} as unknown as typeof MediaSource;

const source = (streaming?: boolean) =>
	({ streaming }) as unknown as MediaSource;

/** A `<video>` with `buffered` ranges and a playhead, recording its listeners. */
function video(ranges: [number, number][], currentTime: number) {
	const listeners: Record<string, () => void> = {};
	const el = {
		disableRemotePlayback: false,
		currentTime,
		buffered: {
			length: ranges.length,
			start: (index: number) => ranges[index][0],
			end: (index: number) => ranges[index][1],
		},
		addEventListener: vi.fn((type: string, listener: () => void) => {
			listeners[type] = listener;
		}),
		removeEventListener: vi.fn(),
	};
	return { el: el as unknown as HTMLVideoElement, listeners };
}

describe("mediaSourceKind", () => {
	it("prefers classic MSE where both exist (Safari on a Mac or an iPad)", () => {
		expect(
			mediaSourceKind({ MediaSource: Classic, ManagedMediaSource: Managed }),
		).toEqual({ ctor: Classic, managed: false });
	});

	it("falls back to ManagedMediaSource on an iPhone", () => {
		expect(mediaSourceKind({ ManagedMediaSource: Managed })).toEqual({
			ctor: Managed,
			managed: true,
		});
	});

	it("is null with neither", () => {
		expect(mediaSourceKind({})).toBeNull();
	});
});

describe("streamingPaused", () => {
	it("holds while a managed source says stop and media is buffered", () => {
		expect(streamingPaused(source(false), 12)).toBe(true);
		expect(streamingPaused(source(true), 12)).toBe(false);
	});

	it("fetches into an empty buffer whatever the hint", () => {
		expect(streamingPaused(source(false), 0)).toBe(false);
	});

	it("never holds a classic source, which has no hint", () => {
		expect(streamingPaused(source(), 12)).toBe(false);
		expect(streamingPaused(undefined, 12)).toBe(false);
	});
});

describe("watchManaged", () => {
	it("leaves the element alone for a classic source", () => {
		const { el } = video([], 0);
		watchManaged(el, { ctor: Classic, managed: false }, vi.fn()).release();
		expect(el.disableRemotePlayback).toBe(false);
		expect(el.addEventListener).not.toHaveBeenCalled();
	});

	it("turns AirPlay off for a managed source, and back on after", () => {
		const { el } = video([], 0);
		const watch = watchManaged(el, { ctor: Managed, managed: true }, vi.fn());
		expect(el.disableRemotePlayback).toBe(true);
		watch.release();
		expect(el.disableRemotePlayback).toBe(false);
		expect(el.removeEventListener).toHaveBeenCalledWith(
			"waiting",
			expect.any(Function),
		);
	});

	it("reports a stall on an evicted hole, not a pipeline that's behind", () => {
		const onGap = vi.fn();
		const behind = video([[0, 40]], 41);
		watchManaged(behind.el, { ctor: Managed, managed: true }, onGap);
		behind.listeners.waiting();
		expect(onGap).not.toHaveBeenCalled();

		const evicted = video(
			[
				[0, 40],
				[55, 70],
			],
			40.2,
		);
		watchManaged(evicted.el, { ctor: Managed, managed: true }, onGap);
		evicted.listeners.waiting();
		expect(onGap).toHaveBeenCalledOnce();
	});
});
