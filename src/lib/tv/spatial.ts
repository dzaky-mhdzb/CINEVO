/**
 * Spatial navigation for a TV remote: the arrow keys move focus to the
 * nearest focusable element in that direction, the way a TV app does, since a
 * remote has no Tab key and no pointer.
 */

export type Direction = "up" | "down" | "left" | "right";

export interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

const ARROWS: Record<string, Direction> = {
	ArrowUp: "up",
	ArrowDown: "down",
	ArrowLeft: "left",
	ArrowRight: "right",
};

export function arrowDirection(key: string): Direction | null {
	return ARROWS[key] ?? null;
}

/** How far apart two spans are on one axis: 0 when they overlap. */
function gap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
	if (bEnd < aStart) {
		return aStart - bEnd;
	}
	if (bStart > aEnd) {
		return bStart - aEnd;
	}
	return 0;
}

// Sideways distance costs more than distance ahead: Down from a poster goes
// to the one right under it, not a nearer one off to the side.
const SIDEWAYS_WEIGHT = 3;

/**
 * Index of the best box to move to from `from`, or -1. A candidate must lie
 * ahead in the direction (its centre past `from`'s centre, its near edge not
 * behind `from`'s near edge). Among those, the score is the gap ahead plus
 * the weighted sideways gap, with the centre-to-centre offset as tie-break.
 */
export function pickNext(from: Box, candidates: Box[], dir: Direction): number {
	const fromX = (from.left + from.right) / 2;
	const fromY = (from.top + from.bottom) / 2;
	let best = -1;
	let bestScore = Number.POSITIVE_INFINITY;
	candidates.forEach((box, index) => {
		const x = (box.left + box.right) / 2;
		const y = (box.top + box.bottom) / 2;
		let ahead: boolean;
		let main: number;
		let side: number;
		let offset: number;
		switch (dir) {
			case "right":
				ahead = x > fromX && box.left > from.left;
				main = Math.max(0, box.left - from.right);
				side = gap(from.top, from.bottom, box.top, box.bottom);
				offset = Math.abs(y - fromY);
				break;
			case "left":
				ahead = x < fromX && box.right < from.right;
				main = Math.max(0, from.left - box.right);
				side = gap(from.top, from.bottom, box.top, box.bottom);
				offset = Math.abs(y - fromY);
				break;
			case "down":
				ahead = y > fromY && box.top > from.top;
				main = Math.max(0, box.top - from.bottom);
				side = gap(from.left, from.right, box.left, box.right);
				offset = Math.abs(x - fromX);
				break;
			default:
				ahead = y < fromY && box.bottom < from.bottom;
				main = Math.max(0, from.top - box.bottom);
				side = gap(from.left, from.right, box.left, box.right);
				offset = Math.abs(x - fromX);
		}
		if (!ahead) {
			return;
		}
		const score = main + side * SIDEWAYS_WEIGHT + offset / 1000;
		if (score < bestScore) {
			bestScore = score;
			best = index;
		}
	});
	return best;
}

const FOCUSABLE =
	'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable="true"]';

// The topmost open layer owns the remote: focus never leaves an open dialog,
// sheet or drawer for the page underneath.
const LAYER =
	'dialog[open], [aria-modal="true"], [role="dialog"][data-state="open"], [data-vaul-drawer][data-state="open"]';

function scopeOf(doc: Document): ParentNode {
	const layers = doc.querySelectorAll<HTMLElement>(LAYER);
	return layers.length > 0 ? layers[layers.length - 1] : doc;
}

/** A control the remote can land on (not a container focused by script). */
export function usable(element: HTMLElement): boolean {
	if (
		element.tabIndex < 0 ||
		element.hasAttribute("data-remote-skip") ||
		(element as HTMLButtonElement).disabled ||
		element.closest("[inert], [aria-hidden='true']")
	) {
		return false;
	}
	const rect = element.getBoundingClientRect();
	if (rect.width <= 1 || rect.height <= 1) {
		return false;
	}
	const style = getComputedStyle(element);
	// Screen-reader-only (the "Skip to content" link) is clipped away: a remote
	// user can't see it to land on it.
	const clipped =
		style.clipPath.startsWith("inset(50%") ||
		style.clip === "rect(0px, 0px, 0px, 0px)";
	return (
		!clipped && style.visibility !== "hidden" && style.pointerEvents !== "none"
	);
}

function boxOf(element: Element): Box {
	const rect = element.getBoundingClientRect();
	return {
		left: rect.left,
		top: rect.top,
		right: rect.right,
		bottom: rect.bottom,
	};
}

export function focusables(doc: Document = document): HTMLElement[] {
	return [...scopeOf(doc).querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
		usable,
	);
}

/** Focus `element` and bring it into view inside its own scroller (a rail). */
export function focusInto(element: HTMLElement) {
	element.focus({ preventScroll: true });
	element.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// Room the sticky top bar takes plus a margin, and a margin at the bottom, in
// rem: TV mode scales the root size, and the bar with it.
const TOP_CLEARANCE_REM = 6;
const BOTTOM_CLEARANCE_REM = 2;

/** Inside something `position: fixed` or `sticky`. */
function pinned(element: Element): boolean {
	for (
		let node: Element | null = element;
		node && node !== element.ownerDocument.documentElement;
		node = node.parentElement
	) {
		const { position } = getComputedStyle(node);
		if (position === "fixed" || position === "sticky") {
			return true;
		}
	}
	return false;
}

function rem(element: Element): number {
	const root = element.ownerDocument.documentElement;
	return Number.parseFloat(getComputedStyle(root).fontSize) || 16;
}

/**
 * Keep the focused element well inside the window, centred vertically once it
 * nears an edge. Scrolls the window only, never a rail: a rail's own smooth
 * scroll along its row runs undisturbed, where a second `scrollIntoView` on
 * both axes used to cut it short and leave the card half off screen.
 */
export function keepInView(element: Element) {
	// The top bar doesn't move with the page: scrolling can't bring it closer.
	if (pinned(element)) {
		return;
	}
	const rect = element.getBoundingClientRect();
	const top = TOP_CLEARANCE_REM * rem(element);
	const bottom = innerHeight - BOTTOM_CLEARANCE_REM * rem(element);
	// On the page's first screen (a hero and its buttons): show the page from
	// its top, so the artwork stays whole instead of sliding under the bar.
	if (rect.bottom + scrollY <= bottom) {
		if (scrollY > 0) {
			window.scrollTo({ top: 0, behavior: "instant" });
		}
		return;
	}
	const fits = rect.top >= top && rect.bottom <= bottom;
	// Taller than the screen: centring it would hide its own top.
	if (fits || rect.height > bottom - top) {
		return;
	}
	const centre = (rect.top + rect.bottom) / 2;
	window.scrollBy({ top: centre - innerHeight / 2, behavior: "instant" });
}

/** Move focus from `current` one step in `dir`. False when nothing lies that way. */
export function moveFocus(current: HTMLElement, dir: Direction): boolean {
	const candidates = focusables(current.ownerDocument).filter(
		(element) => element !== current && !current.contains(element),
	);
	const index = pickNext(
		boxOf(current),
		candidates.map((element) => boxOf(element)),
		dir,
	);
	if (index < 0) {
		return false;
	}
	focusInto(candidates[index]);
	return true;
}

/**
 * Nothing focused yet: start from the first focusable element on screen in
 * reading order, past the page's top bar when there is content below it.
 */
export function focusFirst(doc: Document = document): boolean {
	const visible = focusables(doc).filter((element) => {
		const box = boxOf(element);
		return box.bottom > 0 && box.top < innerHeight;
	});
	const main = visible.find((element) => element.closest("main"));
	const first = main ?? visible[0];
	if (!first) {
		return false;
	}
	focusInto(first);
	return true;
}
