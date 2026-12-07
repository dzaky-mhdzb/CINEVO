import { redirect } from "@sveltejs/kit";
import { maintenanceState } from "#lib/admin/maintenance-data.js";
import { DATABASE } from "#lib/services/index.js";
import { resolve } from "$app/paths";
import type { PageServerLoad } from "./$types";

/** Where the site sends everyone while an admin has maintenance on; home again once it's off. */
export const load: PageServerLoad = ({ locals, setHeaders }) => {
	const state = maintenanceState(locals.services.get(DATABASE).tryConnect());
	if (!state.enabled) {
		redirect(303, resolve("/(protected)/(app)"));
	}
	setHeaders({ "cache-control": "no-store", "retry-after": "300" });
	return { message: state.message };
};
