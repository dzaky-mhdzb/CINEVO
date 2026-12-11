import { serviceToken } from "#lib/services/index.js";
import type { DeviceLinks } from "./links.ts";

/** Who approved a device's sign-in: the built-in backend account to sign it in as. */
export interface DeviceGrant {
	userId: string;
	email: string;
}

/** Server, process-wide: sign-ins by QR code waiting for a phone, in memory. */
export const DEVICE_LINKS =
	serviceToken<DeviceLinks<DeviceGrant>>("DeviceLinks");
