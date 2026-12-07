/**
 * Maintenance mode: while on, the site's pages send everyone but admins to
 * the maintenance page. Pure, so the gate's path rules stay unit-tested.
 */

/** The admin's message until they write their own: the site's audience reads Indonesian. */
export const DEFAULT_MAINTENANCE_MESSAGE =
	"Mohon maaf, kami sedang maintenance. Silakan tunggu beberapa saat.";
export const MAX_MAINTENANCE_MESSAGE = 500;

export const MAINTENANCE_PATH = "/maintenance";

export interface MaintenanceState {
	enabled: boolean;
	message: string;
}

// The gateway's webhook (a payment made just before keeps counting), the
// container's health probe, and the maintenance page itself.
const OPEN_PREFIXES = [
	MAINTENANCE_PATH,
	"/api/health",
	"/api/payments/",
	"/_app/immutable/",
	"/_app/version.json",
];

/**
 * Whether a request on the site goes through while maintenance is on. Files
 * (anything with an extension: icons, the manifest, the service worker) and
 * the paths above always do. Signed out, so do the sign-in pages and their
 * remote calls, so an admin can still sign in on the site to look around.
 */
export function openDuringMaintenance(
	path: string,
	signedIn: boolean,
): boolean {
	if (
		OPEN_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix))
	) {
		return true;
	}
	const last = path.slice(path.lastIndexOf("/") + 1);
	if (/\.[a-z0-9]{1,12}$/i.test(last) && !last.endsWith(".json")) {
		return true;
	}
	return (
		!signedIn && (path.startsWith("/auth/") || path.startsWith("/_app/remote/"))
	);
}
