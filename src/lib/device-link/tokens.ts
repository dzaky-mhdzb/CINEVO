import type { AuthSession } from "#lib/nuvio/index.js";
import { serviceToken } from "#lib/services/index.js";
import type { AppHandoffs } from "./app-handoffs.ts";
import type { DeviceLinks } from "./links.ts";

/** Who approved a device's sign-in: the built-in backend account to sign it in as. */
export interface DeviceGrant {
	userId: string;
	email: string;
}

/** Server, process-wide: sign-ins by QR code waiting for a phone, in memory. */
export const DEVICE_LINKS =
	serviceToken<DeviceLinks<DeviceGrant>>("DeviceLinks");

/** A Google sign-in the phone's browser finished, waiting for the Android app to take it. */
export interface AppHandoffGrant {
	session: AuthSession;
	email: string;
	redirectTo: string;
}

/** Server, process-wide: Google sign-ins on their way from the browser to the app, in memory. */
export const APP_HANDOFFS =
	serviceToken<AppHandoffs<AppHandoffGrant>>("AppHandoffs");
