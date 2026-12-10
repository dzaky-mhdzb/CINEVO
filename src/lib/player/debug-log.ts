/**
 * Timings for the player, off unless asked for: `?playerdebug=1` on any page
 * turns it on for this browser (`?playerdebug=0` off again). Kept in memory
 * only and shown over the player, so it can be read on a phone without a
 * cable to a computer. Nothing leaves the browser.
 */

const KEY = "cinevo:player-debug";
const KEEP = 8;

type Listener = (lines: readonly string[]) => void;

let enabled: boolean | null = null;
let lines: string[] = [];
const listeners = new Set<Listener>();

function storage(): Storage | null {
	try {
		return typeof localStorage === "undefined" ? null : localStorage;
	} catch {
		return null;
	}
}

/** Reads the switch from the URL, then from this browser. */
export function playerDebugEnabled(): boolean {
	if (enabled !== null) {
		return enabled;
	}
	const store = storage();
	const asked =
		typeof location === "undefined"
			? null
			: new URLSearchParams(location.search).get("playerdebug");
	if (asked === "1") {
		store?.setItem(KEY, "1");
	} else if (asked === "0") {
		store?.removeItem(KEY);
	}
	enabled = store?.getItem(KEY) === "1";
	return enabled;
}

const round = (value: unknown) =>
	typeof value === "number" ? Math.round(value * 10) / 10 : value;

/** One timing: `event` and its numbers, newest last. */
export function playerLog(event: string, data: Record<string, unknown> = {}) {
	if (!playerDebugEnabled()) {
		return;
	}
	const fields = Object.entries(data)
		.map(([name, value]) => `${name}=${round(value)}`)
		.join(" ");
	const stamp = new Date().toTimeString().slice(0, 8);
	lines = [...lines, `${stamp} ${event} ${fields}`].slice(-KEEP);
	for (const listener of listeners) {
		listener(lines);
	}
}

/** Called with the latest lines on every new one. Returns the unsubscribe. */
export function onPlayerLog(listener: Listener): () => void {
	listeners.add(listener);
	listener(lines);
	return () => listeners.delete(listener);
}
