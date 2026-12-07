import type { Database } from "bun:sqlite";
import {
	DEFAULT_MAINTENANCE_MESSAGE,
	MAX_MAINTENANCE_MESSAGE,
	type MaintenanceState,
} from "./maintenance.ts";

const ENABLED_KEY = "maintenance.enabled";
const MESSAGE_KEY = "maintenance.message";

function read(db: Database, key: string): string | null {
	return (
		db
			.query<{ value: string }, [string]>(
				"SELECT value FROM settings WHERE key = ?",
			)
			.get(key)?.value ?? null
	);
}

/** Off, with the default message, until an admin says otherwise (or with no database). */
export function maintenanceState(db: Database | null): MaintenanceState {
	if (!db) {
		return { enabled: false, message: DEFAULT_MAINTENANCE_MESSAGE };
	}
	return {
		enabled: read(db, ENABLED_KEY) === "1",
		message: read(db, MESSAGE_KEY) ?? DEFAULT_MAINTENANCE_MESSAGE,
	};
}

export function setMaintenance(db: Database, state: MaintenanceState): void {
	const message =
		state.message.trim().slice(0, MAX_MAINTENANCE_MESSAGE) ||
		DEFAULT_MAINTENANCE_MESSAGE;
	const upsert = db.query(
		`INSERT INTO settings (key, value) VALUES ($key, $value)
		 ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
	);
	db.transaction(() => {
		upsert.run({ $key: ENABLED_KEY, $value: state.enabled ? "1" : "0" });
		upsert.run({ $key: MESSAGE_KEY, $value: message });
	})();
}
