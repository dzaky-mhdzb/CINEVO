import type { PageServerLoad } from "./$types";

/** The one-time code is in the address: keep the page out of caches and referrers. */
export const load: PageServerLoad = ({ setHeaders }) => {
	setHeaders({ "cache-control": "no-store", "referrer-policy": "no-referrer" });
};
