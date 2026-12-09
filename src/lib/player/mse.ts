/**
 * Which Media Source Extensions this browser offers. Classic `MediaSource`
 * where it exists (Chromium, Firefox, Safari on a Mac or an iPad); else
 * WebKit's `ManagedMediaSource`, the only kind on an iPhone (iOS 17.1+), and
 * so in every iPhone browser, all of which run WebKit.
 *
 * A managed source takes the same appends, with three differences the
 * pipeline has to honour: it only opens on an element whose remote playback
 * (AirPlay) is disabled, it says when the page should fetch (`streaming`,
 * with `startstreaming` / `endstreaming` events) to save power, and it may
 * evict buffered media under memory pressure (`bufferedchange` on the buffer).
 * TypeScript's DOM lib has no types for it yet, hence the shapes here.
 */

import { stalledOnGap, timeRanges } from "./transmux.ts";

export interface MseKind {
	ctor: typeof MediaSource;
	/** A `ManagedMediaSource`: see above for what that changes. */
	managed: boolean;
}

interface MseScope {
	MediaSource?: typeof MediaSource;
	ManagedMediaSource?: typeof MediaSource;
}

/** The MSE this browser offers, preferring the classic one; `null` for none. */
export function mediaSourceKind(
	scope: MseScope = globalThis as MseScope,
): MseKind | null {
	if (scope.MediaSource) {
		return { ctor: scope.MediaSource, managed: false };
	}
	if (scope.ManagedMediaSource) {
		return { ctor: scope.ManagedMediaSource, managed: true };
	}
	return null;
}

/**
 * Whether to hold the next fetch: a managed source asked the page to stop for
 * now (`endstreaming`, to save power) while `bufferedAhead` seconds are still
 * buffered. An empty buffer always fetches, so a hint that never flips back
 * can't stall playback. Always false for a classic source, which has no hint.
 */
export function streamingPaused(
	source: MediaSource | undefined,
	bufferedAhead: number,
): boolean {
	return (
		bufferedAhead > 0 &&
		(source as (MediaSource & { streaming?: boolean }) | undefined)
			?.streaming === false
	);
}

export interface ManagedWatch {
	/** Watches the source's buffer once it exists. */
	watch: (buffer: SourceBuffer) => void;
	/** Puts the element back as it was. */
	release: () => void;
}

/**
 * Readies `el` for a source of this kind. A managed source opens only with
 * AirPlay off, and `onGap` runs when playback stalls on a hole it evicted
 * ahead of the playhead (`stalledOnGap`), checked on every `waiting` and every
 * `bufferedchange`. A classic source changes nothing.
 */
export function watchManaged(
	el: HTMLVideoElement,
	kind: MseKind,
	onGap: () => void,
): ManagedWatch {
	if (!kind.managed) {
		return { watch: () => undefined, release: () => undefined };
	}
	const check = () => {
		if (stalledOnGap(timeRanges(el.buffered), el.currentTime)) {
			onGap();
		}
	};
	const wasDisabled = el.disableRemotePlayback;
	el.disableRemotePlayback = true;
	el.addEventListener("waiting", check);
	return {
		watch: (buffer) => buffer.addEventListener("bufferedchange", check),
		release: () => {
			el.removeEventListener("waiting", check);
			el.disableRemotePlayback = wasDisabled;
		},
	};
}
