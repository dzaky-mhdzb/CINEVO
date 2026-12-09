import { NUVIO_ADMIN_PORT } from "$app/env/private";
import type { LayoutServerLoad } from "./$types";

export const load: LayoutServerLoad = ({ locals }) => ({
	user: locals.session?.user ?? null,
	// The admin port signs out into its own login page: the error page picks
	// which sign-out to offer from this.
	adminPort: NUVIO_ADMIN_PORT !== null && locals.adminArea,
});
