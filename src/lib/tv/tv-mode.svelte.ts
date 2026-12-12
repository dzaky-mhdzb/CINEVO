import { browser } from "$app/env";
import { resolve } from "$app/paths";
import { isBackKey, looksLikeTv } from "./detect.ts";
import {
	arrowDirection,
	type Direction,
	focusFirst,
	keepInView,
	moveFocus,
	usable,
} from "./spatial.ts";

export type TvPreference = "auto" | "on" | "off";

const STORAGE_KEY = "cinevo:tv-mode";

function readPreference(): TvPreference {
	try {
		const stored = localStorage.getItem(STORAGE_KEY);
		return stored === "on" || stored === "off" ? stored : "auto";
	} catch {
		return "auto";
	}
}

/**
 * TV mode: per device, not per profile (the same profile is watched on a
 * phone and a TV), so it lives in `localStorage`. While active, the arrow
 * keys move focus between controls, focus gets a ring big enough to see from
 * the sofa, and the remote's Back closes what is open before leaving.
 */
class TvMode {
	#preference = $state<TvPreference>("auto");
	#detected = $state(false);

	get preference(): TvPreference {
		return this.#preference;
	}

	get detected(): boolean {
		return this.#detected;
	}

	get active(): boolean {
		return this.#preference === "auto"
			? this.#detected
			: this.#preference === "on";
	}

	setPreference(preference: TvPreference) {
		this.#preference = preference;
		try {
			localStorage.setItem(STORAGE_KEY, preference);
		} catch {
			// storage unavailable: it lasts for this visit
		}
		this.#apply();
	}

	/** Read the device's choice and start listening. Returns the teardown. */
	install(): () => void {
		if (!browser) {
			return () => undefined;
		}
		this.#preference = readPreference();
		this.#detected = looksLikeTv(navigator.userAgent, navigator.maxTouchPoints);
		this.#apply();
		const onKeydown = (event: KeyboardEvent) => {
			if (this.active) {
				handleRemoteKey(event);
			}
		};
		// Capture: runs before a page's own shortcuts see the arrow.
		// However focus moved (here, or by a rail's own arrow keys), the window
		// follows it: a TV has no mouse wheel to scroll with.
		const onFocusin = (event: FocusEvent) => {
			// Only a control: a navigation focuses `<main>` for screen readers,
			// and centring that would drop every page in at its middle.
			if (
				this.active &&
				event.target instanceof HTMLElement &&
				usable(event.target)
			) {
				keepInView(event.target);
			}
		};
		window.addEventListener("keydown", onKeydown, true);
		window.addEventListener("focusin", onFocusin);
		return () => {
			window.removeEventListener("keydown", onKeydown, true);
			window.removeEventListener("focusin", onFocusin);
		};
	}

	#apply() {
		document.documentElement.toggleAttribute("data-tv", this.active);
	}
}

export const tvMode = new TvMode();

// Text the arrow keys edit: Left / Right move the caret, so only Up / Down
// leave the field.
const TEXT_FIELD =
	'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]), [contenteditable="true"]';
// Widgets that own all four arrows (menus, lists, a textarea, a select).
const OWNS_ARROWS =
	'textarea, select, [role="menu"], [role="menubar"], [role="listbox"], [role="tree"], [role="grid"]';
// Widgets that own Left / Right only: sliders, tab strips, radio groups, and
// the poster rails, which move along their own row (one card per row is
// focusable from outside it, so Up / Down return to where the row was left).
const OWNS_SIDEWAYS =
	'input[type="range"], [role="slider"], [role="tablist"], [role="radiogroup"], [data-rail-track]';

// An open overlay the remote's Back should close first.
const OPEN_OVERLAY =
	'dialog[open], [aria-modal="true"], [role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]';

/**
 * A surface (the video player) that handles the arrows itself while nothing
 * in it has focus: there they seek and show the controls instead.
 */
const REMOTE_SURFACE = "[data-remote-surface]";

function handleRemoteKey(event: KeyboardEvent) {
	if (
		event.defaultPrevented ||
		event.ctrlKey ||
		event.metaKey ||
		event.altKey
	) {
		return;
	}
	const active =
		document.activeElement instanceof HTMLElement &&
		document.activeElement !== document.body
			? document.activeElement
			: null;

	if (
		isBackKey(event) ||
		(event.key === "Backspace" && !active?.closest(TEXT_FIELD))
	) {
		goBack(event, active);
		return;
	}

	const dir = arrowDirection(event.key);
	if (dir && moveByArrow(active, dir)) {
		event.preventDefault();
	}
}

/** Whether `active` keeps this arrow to itself (a caret, a slider, a menu). */
function ownsArrow(active: HTMLElement, dir: Direction): boolean {
	if (active.closest(OWNS_ARROWS)) {
		return true;
	}
	const sideways = dir === "left" || dir === "right";
	return (
		sideways &&
		(Boolean(active.closest(OWNS_SIDEWAYS)) || active.matches(TEXT_FIELD))
	);
}

/** One arrow press: true when focus moved (and the key is used up). */
function moveByArrow(active: HTMLElement | null, dir: Direction): boolean {
	if (active && ownsArrow(active, dir)) {
		return false;
	}
	// Nothing focused yet, or only a container a navigation focused for screen
	// readers (`<main>`): the first press lands on a control, except over the
	// player, where it seeks.
	if (!(active && usable(active))) {
		return !document.querySelector(REMOTE_SURFACE) && focusFirst();
	}
	return moveFocus(active, dir);
}

/** The sign-in pages: nothing to go back to before them. */
function signedOutPage(path: string): boolean {
	const pages: string[] = [
		resolve("auth/sign-in"),
		resolve("auth/qr"),
		resolve("auth/sign-up"),
	];
	return pages.includes(path);
}

// How long a `history.back()` gets to move before Back counts as stuck.
const BACK_SETTLE_MS = 500;

function goBack(event: KeyboardEvent, active: HTMLElement | null) {
	const overlay = document.querySelector(OPEN_OVERLAY);
	const home = resolve("/(protected)/(app)");
	// Home, or signed out (going back from there lands on "/", which only
	// sends a signed-out TV to sign in again), with nothing open: the TV's own
	// Back takes it (leave the browser, close the app).
	if (
		!(overlay || active?.closest(REMOTE_SURFACE)) &&
		(location.pathname === home || signedOutPage(location.pathname))
	) {
		return;
	}
	event.preventDefault();
	if (overlay) {
		// Every overlay here closes on Escape.
		(active ?? document.body).dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		return;
	}
	// On the player's controls: put them away first, so the next Back leaves.
	if (active?.closest(REMOTE_SURFACE)) {
		active.blur();
		return;
	}
	// A page opened straight from a link has nothing behind it in the app:
	// when Back doesn't move, it goes home instead of doing nothing.
	const from = location.href;
	history.back();
	setTimeout(() => {
		if (location.href === from) {
			location.assign(home);
		}
	}, BACK_SETTLE_MS);
}
