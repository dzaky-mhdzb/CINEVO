// Whether a media hero is on the page right now. The app header floats over a
// hero in the hero's dark palette; with no hero under it (the home skeleton, a
// server with no catalogs, expired access) it keeps the page's own, or its
// links go light-on-light in light mode.
//
// Only ever changed from an `$effect`, which never runs on the server, so the
// module-level count can't leak between requests.
import { untrack } from "svelte";

let count = $state(0);

export const heroPresence = {
	get present(): boolean {
		return count > 0;
	},
	/** Call from an `$effect`; returns the cleanup that undoes it. The update
	 *  is untracked: `count += 1` also reads `count`, and an effect that
	 *  depends on what it writes re-runs until Svelte gives up. */
	enter(): () => void {
		untrack(() => {
			count += 1;
		});
		return () => {
			untrack(() => {
				count -= 1;
			});
		};
	},
};
