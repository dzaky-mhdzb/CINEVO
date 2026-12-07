import * as v from "valibot";
import { MAX_MAINTENANCE_MESSAGE } from "#lib/admin/maintenance.js";
import {
	maintenanceState,
	setMaintenance,
} from "#lib/admin/maintenance-data.js";
import { requireAdmin } from "#lib/server/guards.js";
import { DATABASE } from "#lib/services/index.js";
import { command } from "$app/server";

/** Turns maintenance mode on or off, with the message the site shows meanwhile. */
export const setMaintenanceMode = command(
	v.object({
		enabled: v.boolean(),
		message: v.pipe(v.string(), v.maxLength(MAX_MAINTENANCE_MESSAGE)),
	}),
	({ enabled, message }) => {
		const { event } = requireAdmin();
		const db = event.locals.services.get(DATABASE).connect();
		setMaintenance(db, { enabled, message });
		return maintenanceState(db);
	},
);
