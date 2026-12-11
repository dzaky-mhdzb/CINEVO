import { afterNavigate, beforeNavigate, goto } from "$app/navigation";

const DETAIL_ROUTE = "/detail/[type]/[id]";

function isPlayer(routeId: string | null | undefined): boolean {
	return Boolean(routeId?.includes("/player/"));
}

/**
 * Leaving the player never leaves it in the history: the browser's back
 * button (or /detail's own Back, which is `history.back()`) must not reopen
 * it, where a still-loading player used to save position 0 over the real
 * one. Player-to-player hops (episodes, next episode, another source)
 * replace their entry for the same reason, so the player is always one
 * entry deep.
 *
 * Opened from this title's detail page, that page is the entry right behind,
 * so going back to it is `history.back()`: no duplicate detail entry to step
 * through. Anything else (a reload, Continue watching, a shared link)
 * replaces the player with where it goes. In-player links out (Details, More
 * like this) take the same path.
 */
export function createPlayerExit() {
	// The detail page's `id` param the player was opened from, if any.
	let openedFrom: string | null = null;

	afterNavigate(({ from, type }) => {
		if (isPlayer(from?.route.id)) {
			return;
		}
		openedFrom =
			(type === "link" || type === "goto") &&
			from?.route.id?.endsWith(DETAIL_ROUTE)
				? (from.params?.id ?? null)
				: null;
	});

	function leave(url: string | URL, toDetailOf: string | null) {
		if (openedFrom !== null && toDetailOf === openedFrom) {
			history.back();
			return;
		}
		void goto(url, { replaceState: true });
	}

	beforeNavigate((nav) => {
		const to = nav.to;
		if (
			nav.type !== "link" ||
			!to?.route.id ||
			isPlayer(to.route.id) ||
			to.url.origin !== location.origin
		) {
			return;
		}
		nav.cancel();
		leave(
			to.url,
			to.route.id.endsWith(DETAIL_ROUTE) ? (to.params?.id ?? null) : null,
		);
	});

	return { leave };
}
