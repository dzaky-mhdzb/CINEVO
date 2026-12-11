interface ProgressDeps {
	video: () => HTMLVideoElement | null;
	duration: () => number;
	/** The bound `currentTime`: still the last real position once the media is torn down. */
	currentTime: () => number;
	/** Where this source was asked to start: the resume position. */
	startTime: () => number;
	onProgress?: (position: number, duration: number) => void;
}

/**
 * Persist watch position: a 15s heartbeat while playing, plus a flush on pause,
 * tab-hide, `pagehide` and unmount (closing the tab mid-episode otherwise loses
 * up to 15s and the unmount save never runs).
 *
 * Nothing is saved until `begin()` (the first frame played): a player left
 * while still loading sits at 0, before the seek to the resume position, and
 * saving that wiped the viewer's progress.
 */
export function createProgressReporter(deps: ProgressDeps) {
	// Furthest position reported for the current source : guards against a
	// transient `currentTime` reset (e.g. right after a recovery `video.load()`)
	// pushing `position: 0` over real progress. Cleared via `reset()`.
	let furthest = 0;
	let begun = false;

	function flush() {
		if (!begun) {
			return;
		}
		const video = deps.video();
		const duration = deps.duration();
		// On unmount the media teardown (`load()` with no source) runs first.
		const position =
			video && video.readyState > 0 ? video.currentTime : deps.currentTime();
		if (!(duration > 0 && Number.isFinite(position))) {
			return;
		}
		if (position < 5 && furthest > 30) {
			return;
		}
		furthest = Math.max(furthest, position);
		deps.onProgress?.(position, duration);
	}

	$effect(() => {
		const timer = setInterval(() => {
			const video = deps.video();
			if (video && !video.paused) {
				flush();
			}
		}, 15_000);
		return () => clearInterval(timer);
	});

	$effect(() => {
		if (typeof document === "undefined") {
			return;
		}
		const onHide = () => {
			if (document.visibilityState === "hidden") {
				flush();
			}
		};
		document.addEventListener("visibilitychange", onHide);
		window.addEventListener("pagehide", flush);
		return () => {
			document.removeEventListener("visibilitychange", onHide);
			window.removeEventListener("pagehide", flush);
		};
	});

	$effect(() => () => flush());

	return {
		flush,
		/** Playback really started: from here on the position is the viewer's. */
		begin() {
			if (begun) {
				return;
			}
			begun = true;
			furthest = Math.max(furthest, deps.startTime());
		},
		reset() {
			furthest = 0;
			begun = false;
		},
	};
}
