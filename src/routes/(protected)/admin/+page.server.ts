import { fetchManifest } from "#lib/addons/manifest.js";
import { pinnedAddons } from "#lib/addons/pinned-config.js";
import { isLocked, listAllowlist } from "#lib/admin/admin-data.js";
import { pullBackendRequests } from "#lib/admin/backends-data.js";
import { maintenanceState } from "#lib/admin/maintenance-data.js";
import {
	activePerDay,
	newAccountsPerDay,
	playsPerDay,
	signInsPerDay,
	statsOverview,
	topTitles,
	weeklyNewAndReturning,
} from "#lib/admin/stats-data.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { sitePort, siteUrl } from "#lib/server/admin-port.js";
import { requireAdmin } from "#lib/server/guards.js";
import { pinnedFetch } from "#lib/server/safe-fetch.js";
import { ADMIN_NOTIFICATIONS } from "#lib/services/admin-notifier.service.js";
import { ADMIN, CACHE, DATABASE, LOGGER } from "#lib/services/index.js";
import type { Logger } from "#lib/services/logger.service.js";
import { MAILER_SERVICE } from "#lib/services/mailer.service.js";
import { PAYMENTS } from "#lib/services/payments.service.js";
import { dev } from "$app/env";
import { NUVIO_ADMIN_PORT, NUVIO_PUBLIC_URL } from "$app/env/private";
import { resolve } from "$app/paths";
import type { PageServerLoad } from "./$types";

function deferred<T>(
	logger: Logger,
	block: string,
	compute: () => T | Promise<T>,
	fallback: T,
): Promise<T> {
	return Promise.resolve()
		.then(compute)
		.catch((cause: unknown) => {
			logger.error("Admin block failed", { block, error: cause });
			return fallback;
		});
}

/** Unreachable addons stay listed, named by their URL. */
function defaultAddonViews(
	db: Parameters<typeof pinnedAddons>[0],
	cache: NonNullable<Parameters<typeof fetchManifest>[2]>["cache"],
) {
	return Promise.all(
		pinnedAddons(db).map((url) =>
			fetchManifest(url, pinnedFetch, { cache })
				.then(({ manifest }) => ({
					url,
					name: manifest.name,
					version: manifest.version,
					description: manifest.description ?? null,
					logo: manifest.logo ?? null,
					types: manifest.types,
					reachable: true,
				}))
				.catch(() => ({
					url,
					name: null,
					version: null,
					description: null,
					logo: null,
					types: [] as string[],
					reachable: false,
				})),
		),
	);
}

export const load: PageServerLoad = () => {
	const { event, email } = requireAdmin();
	const services = event.locals.services;
	const db = services.get(DATABASE).connect();
	const notifications = services.get(ADMIN_NOTIFICATIONS);
	const logger = services.get(LOGGER).scoped("Admin");
	const builtIn = services.get(BUILT_IN_BACKEND);
	const cache = services.get(CACHE);
	const siteHref =
		NUVIO_ADMIN_PORT === null
			? resolve("/(protected)/(app)")
			: siteUrl(event.url, sitePort(dev), NUVIO_PUBLIC_URL);
	// Where BinderPay must post: the site's public address, not this port's.
	const siteOrigin = NUVIO_PUBLIC_URL ?? new URL(siteHref, event.url).origin;
	const payments = services.get(PAYMENTS);
	return {
		adminEmail: email,
		siteHref,
		maintenance: maintenanceState(db),
		payments: deferred(
			logger,
			"payments",
			() => ({
				required: builtIn.paymentRequired(),
				packages: payments.packages(),
				gateway: payments.gatewaySettings(),
				orders: payments.list(100),
				webhookUrl: `${siteOrigin}/api/payments/binderpay`,
			}),
			null,
		),
		users: deferred(
			logger,
			"users",
			() => ({ users: builtIn.users(), trialDays: builtIn.trialDays() }),
			{ users: [], trialDays: 0 },
		),
		vouchers: deferred(logger, "vouchers", () => builtIn.vouchers.list(), []),
		defaultAddons: deferred(
			logger,
			"defaultAddons",
			() => defaultAddonViews(db, cache),
			[],
		),
		locked: isLocked(db),
		allowlist: listAllowlist(db),
		admins: [...services.get(ADMIN).emails],
		overview: deferred(logger, "overview", () => statsOverview(db), null),
		activeDays: deferred(logger, "activeDays", () => activePerDay(db), []),
		signInDays: deferred(logger, "signInDays", () => signInsPerDay(db), []),
		newAccountDays: deferred(
			logger,
			"newAccountDays",
			() => newAccountsPerDay(db),
			[],
		),
		playDays: deferred(logger, "playDays", () => playsPerDay(db), []),
		weeks: deferred(logger, "weeks", () => weeklyNewAndReturning(db), []),
		topTitles: deferred(logger, "topTitles", () => topTitles(db), []),
		notifications: deferred(
			logger,
			"notifications",
			() => ({
				items: notifications.list(email),
				emailEnabled: notifications.emailEnabled(email),
			}),
			{ items: [], emailEnabled: false },
		),
		smtp: deferred(
			logger,
			"smtp",
			() => services.get(MAILER_SERVICE).settings(),
			null,
		),
		builtIn: deferred(
			logger,
			"builtIn",
			() => services.get(BUILT_IN_BACKEND).summary(event.url.origin, email),
			null,
		),
		backends: deferred(logger, "backends", () => pullBackendRequests(db), {
			customAllowed: false,
			defaultUrl: "",
			defaultKey: "",
			seen: [],
		}),
	};
};
