import type { Database } from "bun:sqlite";
import process from "node:process";
import { type RequestEvent, redirect } from "@sveltejs/kit";
import {
	type Handle,
	type HandleServerError,
	type ServerInit,
	sequence,
} from "@sveltejs/kit/hooks";
import { canSignIn, isLocked } from "#lib/admin/admin-data.js";
import {
	allowCustomBackendsUnlessSet,
	type BackendPolicy,
	backendPolicy,
	isBannedBackend,
	isDefaultBackend,
	policyOrDefault,
	setDefaultBackend,
} from "#lib/admin/backends-data.js";
import { openDuringMaintenance } from "#lib/admin/maintenance.js";
import { maintenanceState } from "#lib/admin/maintenance-data.js";
import { refuse } from "#lib/app-api/respond.js";
import type { AccessStatus } from "#lib/backend/accounts.js";
import { BUILT_IN_MOUNT } from "#lib/backend/handler.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { toLoginEmail } from "#lib/core/brand.js";
import { makeErrorId } from "#lib/core/error-id.js";
import { m } from "#lib/i18n/index.js";
import { i18nHandle } from "#lib/i18n/server.js";
import { backendOrigin } from "#lib/nuvio/backend.js";
import { NuvioApiError } from "#lib/nuvio/index.js";
import { MAIN_PROFILE } from "#lib/nuvio/profile.js";
import {
	isAdminPath,
	servedOnAdminPort,
	startAdminPort,
	viaAdminPort,
} from "#lib/server/admin-port.js";
import { appMustUpdate } from "#lib/server/app-gate.js";
import { ACTIVITY } from "#lib/services/activity.service.js";
import {
	ADMIN,
	type AdminService,
	type Container,
	DATABASE,
	LOGGER,
	SESSION,
} from "#lib/services/index.js";
import { PAYMENTS } from "#lib/services/payments.service.js";
import { createRequestScope, serverServices } from "#lib/services/server.js";
import type {
	SessionService,
	StoredSession,
} from "#lib/services/session.service.js";
import { SESSION_STORE } from "#lib/services/session-store.service.js";
import { dev } from "$app/env";
import {
	NUVIO_ADMIN_PORT,
	NUVIO_ALLOW_CUSTOM_BACKENDS,
	NUVIO_DATA_DIR,
	NUVIO_DEFAULT_BACKEND,
	NUVIO_SEED_ACCOUNT,
} from "$app/env/private";
import { resolve as resolvePath } from "$app/paths";

/**
 * Resolved per call rather than at module load: `handleError` can fire before
 * anything else has touched the container, and a module-level `.get()` would
 * pin the logger into this module's import side effects.
 */
function hooksLogger() {
	return serverServices.get(LOGGER).scoped("Hooks");
}

// `'unsafe-inline'` on script-src is unavoidable without SvelteKit's CSP nonce
// integration (no svelte.config.js in this setup). Everything else is locked
// down. In dev, Vite's HMR websocket and eval need extra room.
// `'wasm-unsafe-eval'` is for the player's in-browser audio decoders.
// Cloudflare Web Analytics injects its beacon from `static.cloudflareinsights.com`
// (it reports to `cloudflareinsights.com`, which `connect-src https:` covers).
const CLOUDFLARE_BEACON = "https://static.cloudflareinsights.com";
const CONTENT_SECURITY_POLICY = [
	"default-src 'self'",
	dev
		? `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${CLOUDFLARE_BEACON}`
		: `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${CLOUDFLARE_BEACON}`,
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' https: http: data: blob:",
	"media-src 'self' https: blob:",
	"font-src 'self' data:",
	dev ? "connect-src 'self' https: ws: wss:" : "connect-src 'self' https:",
	"worker-src 'self' blob:",
	"frame-src https://www.youtube-nocookie.com",
	"frame-ancestors 'none'",
	"object-src 'none'",
	"base-uri 'self'",
	"form-action 'self'",
].join("; ");

function applySecurityHeaders(headers: Headers): void {
	// A route with a stricter policy of its own (the download proxy) keeps it.
	if (!headers.has("content-security-policy")) {
		headers.set("content-security-policy", CONTENT_SECURITY_POLICY);
	}
	headers.set("x-content-type-options", "nosniff");
	headers.set("x-frame-options", "DENY");
	headers.set("referrer-policy", "strict-origin-when-cross-origin");
	headers.set(
		"permissions-policy",
		"camera=(), microphone=(), geolocation=(), browsing-topics=()",
	);
	if (!dev) {
		headers.set(
			"strict-transport-security",
			"max-age=31536000; includeSubDomains",
		);
	}
}

/** The readable part of whatever `handleError` was handed, for the log line. */
function describe(error: unknown): string {
	if (error instanceof Error) {
		return error.stack ?? error.message;
	}
	if (typeof error === "object" && error !== null && "message" in error) {
		return String((error as { message: unknown }).message);
	}
	return String(error);
}

export const handleError: HandleServerError = ({ event, error, kind }) => {
	// SvelteKit 3 routes app + framework errors through here too; a 404 is
	// noise, not a bug.
	if (kind === "framework" && error.status === 404) {
		return;
	}
	const errorId = makeErrorId();
	const message = `Error on ${event.request.method} ${event.url.pathname}`;
	const fields = { errorId, error: describe(error) };

	if (kind === "unknown") {
		hooksLogger().error(message, fields);
		// Only an unknown error carries a message that could leak internals (a
		// driver string, a path, a query), so it is the only kind whose message
		// is replaced in production. Plain object, never an `Error` instance:
		// this becomes `App.Error` (app.d.ts) and is serialized to the client
		// with devalue, which can't stringify a non-POJO and would turn every
		// uncaught error into an unrelated-looking "Cannot stringify arbitrary
		// non-POJOs" 500.
		return {
			errorId,
			message: dev ? describe(error) : m.error_unknown(),
		};
	}

	// A 403 from a guard, or a rejected remote-function argument, is the app
	// working as designed : worth a line, not an ERROR line.
	hooksLogger().warn(message, fields);
	// Returning only `errorId` lets SvelteKit keep the message it already has
	// (the body passed to `error(...)`, or its own safe text for a framework
	// error) : the one actually written for a user to read.
	return { errorId };
};

/**
 * Requests nobody wants an access line for: probes the browser and the
 * platform make on their own, whose 404s say nothing about this app, and the
 * client's own traffic : remote function calls and the `__data.json` a
 * revalidation fetches, which SvelteKit reports under the page's path.
 */
const SLOW_REQUEST_MS = 1000;

function isLogNoise(event: RequestEvent): boolean {
	if (event.isRemoteRequest || event.isDataRequest) {
		return true;
	}
	// The raw path: SvelteKit strips `__data.json` from `event.url`.
	const pathname = new URL(event.request.url).pathname;
	return (
		pathname === "/favicon.ico" ||
		pathname === "/api/health" ||
		pathname === "/service-worker.js" ||
		pathname.endsWith("/__data.json") ||
		pathname.startsWith("/.well-known/") ||
		pathname.startsWith("/@") ||
		pathname.startsWith("/_app/") ||
		pathname.startsWith("/node_modules/") ||
		pathname.startsWith("/src/")
	);
}

/**
 * Addon metadata the browser may keep for 15 minutes, so going back to a
 * title or a catalog doesn't re-run the addon fan-out. `private` keeps it out
 * of every shared cache : nothing is cached on this server or in front of it.
 * `Vary: Cookie` splits it per session and profile (addons are per profile).
 *
 * Remote queries: only the ones that return addon meta and are never
 * `.refresh()`ed. Page data: a title's page and Discover, but only on a
 * navigation. SvelteKit's `x-sveltekit-invalidated` mask leaves an
 * already-loaded layout at `0` then, while `invalidateAll()` (a Retry button)
 * sends all `1`s and must reach the server.
 */
const CACHED_QUERIES = new Set([
	"getMeta",
	"playbackMeta",
	"browseCatalog",
	"similarTitles",
]);
const CACHED_PAGES = new Set([
	"/(protected)/(app)/(watch)/detail/[type]/[id]",
	"/(protected)/(app)/discover",
]);

function isBrowserCacheable(event: RequestEvent, status: number): boolean {
	if (event.request.method !== "GET" || status !== 200) {
		return false;
	}
	if (event.isRemoteRequest) {
		return CACHED_QUERIES.has(event.url.pathname.split("/").at(-1) ?? "");
	}
	if (!(event.isDataRequest && CACHED_PAGES.has(event.route.id ?? ""))) {
		return false;
	}
	// Read off the raw request: SvelteKit strips the mask from `event.url`.
	const invalidated = new URL(event.request.url).searchParams.get(
		"x-sveltekit-invalidated",
	);
	return invalidated?.includes("0") ?? false;
}

function logAccess(
	services: Container,
	event: RequestEvent,
	status: number,
	startedAt: number,
): void {
	const logger = services.get(LOGGER).scoped("Hooks");
	const ms = Math.round(performance.now() - startedAt);
	const message = `${event.request.method} ${event.url.pathname}`;
	if (status >= 500) {
		logger.error(message, { status, ms });
	} else if (status >= 400) {
		logger.warn(message, { status, ms });
	} else {
		logger.info(message, { status, ms });
	}
}

function isAllowed(
	db: Database,
	policy: BackendPolicy,
	stored: StoredSession,
	admin: AdminService,
): boolean {
	const backend = stored.backend;
	if (isDefaultBackend(backend, policy)) {
		const email = stored.user.email;
		return !email || canSignIn(db, email, admin.isAdmin(email, true));
	}
	// An admin default that has since been replaced is trusted no more.
	if (backend?.trusted) {
		return false;
	}
	// The official API next to an admin default: always on offer, but its email
	// is not this instance's to trust.
	if (backend === null) {
		return !isLocked(db);
	}
	// A user's own backend: its email can't be trusted for the allowlist.
	return (
		policy.customAllowed && !isLocked(db) && !isBannedBackend(db, backend.url)
	);
}

/**
 * Locking the instance, disallowing or banning a custom backend, or moving the
 * default backend has to reach sessions that already exist, or the decision
 * does nothing for 30 days : the session outlives it. Checked per request
 * against the local database, a few indexed lookups. Drops every session the
 * account has here, so the background sync stops for them too.
 */
function evictIfNotAllowed(
	services: Container,
	db: Database | null,
	policy: BackendPolicy,
	stored: StoredSession,
): boolean {
	if (
		!db ||
		(isAllowed(db, policy, stored, services.get(ADMIN)) &&
			!blockedOnBuiltIn(services, stored))
	) {
		return false;
	}
	services.get(LOGGER).warn("Signed out an existing session: not allowed", {
		email: stored.user.email,
		backend: stored.backend ? backendOrigin(stored.backend.url) : "official",
	});
	services.get(SESSION_STORE).deleteAllForUser(stored.accountKey);
	services.get(SESSION).clear();
	return true;
}

/**
 * The session's account on the built-in backend: its access, null when an admin
 * deleted it, undefined when the session is on another backend.
 */
function builtInAccess(
	services: Container,
	stored: StoredSession,
): AccessStatus | null | undefined {
	const builtIn = services.get(BUILT_IN_BACKEND);
	return stored.backend && builtIn.owns(stored.backend)
		? builtIn.accessOf(stored.user.id)
		: undefined;
}

/** A built-in backend account whose access period ran out (see `locals.accessExpired`). */
function accessExpired(
	services: Container,
	stored: StoredSession | null,
): boolean {
	return stored !== null && builtInAccess(services, stored) === "expired";
}

/**
 * An admin suspended or deleted the account: on the built-in backend that ends
 * the session here too, on its next request. A run-out access period does not:
 * that user stays signed in to redeem a voucher (`locals.accessExpired`).
 */
function blockedOnBuiltIn(services: Container, stored: StoredSession): boolean {
	const access = builtInAccess(services, stored);
	return access === null || access === "suspended";
}

/**
 * The built-in backend ended this session on its side (a password change, a
 * sign-out from another device): its token is refused from now on, so every
 * load would fail with a 500 until the access token runs out. Ends it here
 * too, on its next request. Only this session: the account's others are
 * checked on their own.
 */
function revokedOnBuiltIn(services: Container, stored: StoredSession): boolean {
	const builtIn = services.get(BUILT_IN_BACKEND);
	const revoked =
		stored.backend !== null &&
		builtIn.owns(stored.backend) &&
		builtIn.tokenRevoked(stored.access_token);
	if (!revoked) {
		return false;
	}
	services.get(LOGGER).info("Signed out a session the built-in backend ended", {
		email: stored.user.email,
	});
	services.get(SESSION).clear();
	return true;
}

/** Whether the stored session ended since it was signed in, and was signed out here for it. */
function endedSince(
	services: Container,
	db: Database | null,
	policy: BackendPolicy,
	stored: StoredSession,
): boolean {
	return (
		evictIfNotAllowed(services, db, policy, stored) ||
		revokedOnBuiltIn(services, stored)
	);
}

let builtInDefaultChecked = false;

/**
 * `NUVIO_DEFAULT_BACKEND=builtin`: the built-in backend becomes the default on
 * the first request, which is the first time the server knows its own origin
 * (the base URL email links are built from). The process calls it in-process
 * whatever the origin, since `BuiltInBackend.owns` matches path and key only.
 * An admin's own choice of another default is left alone.
 */
function makeBuiltInDefault(origin: string): void {
	if (builtInDefaultChecked || NUVIO_DEFAULT_BACKEND !== "builtin") {
		return;
	}
	builtInDefaultChecked = true;
	const db = serverServices.get(DATABASE).tryConnect();
	if (!db || backendPolicy(db).defaultBackend !== null) {
		return;
	}
	setDefaultBackend(db, {
		url: `${origin}${BUILT_IN_MOUNT}`,
		publishableKey: serverServices.get(BUILT_IN_BACKEND).publishableKey(),
	});
	hooksLogger().warn("Built-in backend made the default", { origin });
}

/** `NUVIO_SEED_ACCOUNT`: one account on the built-in backend, created once. */
async function seedBuiltInAccount(): Promise<void> {
	if (!NUVIO_SEED_ACCOUNT) {
		return;
	}
	const email = toLoginEmail(NUVIO_SEED_ACCOUNT.login);
	const created = await serverServices
		.get(BUILT_IN_BACKEND)
		.createAccount(email, NUVIO_SEED_ACCOUNT.password);
	if (created) {
		hooksLogger().info("Seed account created on the built-in backend", {
			email,
		});
	}
}

/**
 * With an admin port, each port serves its own half: the admin port the
 * dashboard (and the sign-in it needs), the site's port everything but it.
 * Marks the request's `adminArea` on the way.
 */
function adminPortRoute(event: RequestEvent): Response | null {
	event.locals.adminArea =
		NUVIO_ADMIN_PORT === null || viaAdminPort(event.request);
	if (NUVIO_ADMIN_PORT === null) {
		return null;
	}
	const path = event.url.pathname;
	let routed: Response | null;
	if (event.locals.adminArea) {
		routed = servedOnAdminPort(path)
			? null
			: new Response(null, { status: 303, headers: { location: "/admin" } });
	} else {
		routed = isAdminPath(path)
			? new Response("Not found", { status: 404 })
			: null;
	}
	if (routed) {
		applySecurityHeaders(routed.headers);
	}
	return routed;
}

/**
 * Maintenance mode on the site: everyone but an admin is sent to the
 * maintenance page. The admin port (the dashboard that turns it off) and the
 * paths `openDuringMaintenance` names are never held.
 */
function holdForMaintenance(
	event: RequestEvent,
	db: Database | null,
	stored: StoredSession | null,
): void {
	const path = event.url.pathname;
	if (
		(NUVIO_ADMIN_PORT !== null && event.locals.adminArea) ||
		isAdminPath(path) ||
		openDuringMaintenance(path, stored !== null) ||
		!maintenanceState(db).enabled
	) {
		return;
	}
	const trusted = event.locals.session?.trusted ?? false;
	if (
		!event.locals.services
			.get(ADMIN)
			.isAdmin(stored?.user.email ?? null, trusted)
	) {
		redirect(303, resolvePath("maintenance"));
	}
}

/**
 * An Android app behind the published version can't be used until it is
 * updated: the native app is told so in its own API, the old one that showed
 * the site goes to the update page.
 */
async function holdOldApp(event: RequestEvent): Promise<Response | null> {
	const path = event.url.pathname;
	const agent = event.request.headers.get("user-agent");
	if (!(await appMustUpdate(agent, path, NUVIO_DATA_DIR))) {
		return null;
	}
	if (path.startsWith("/api/")) {
		const refused = refuse(426, "update_required");
		applySecurityHeaders(refused.headers);
		return refused;
	}
	redirect(303, resolvePath("update"));
}

/** The signed-in session, or null when signed out or it can't be refreshed now. */
async function readStored(
	session: SessionService,
): Promise<StoredSession | null> {
	try {
		// Refreshes through the session store when due : the one refresh path
		// the background sync shares, so the two never race on a rotated token.
		return await session.read();
	} catch (error) {
		if (!(error instanceof NuvioApiError)) {
			throw error;
		}
		// Upstream hiccup (5xx, 429) mid-refresh: this request goes signed-out,
		// the session is kept, and the next request retries.
		return null;
	}
}

export const appHandle: Handle = async ({ event, resolve }) => {
	const startedAt = performance.now();
	const answered = adminPortRoute(event) ?? (await holdOldApp(event));
	if (answered) {
		return answered;
	}
	makeBuiltInDefault(event.url.origin);
	const services = createRequestScope(event);
	event.locals.services = services;
	const session = services.get(SESSION);
	let stored = await readStored(session);

	const db = services.get(DATABASE).tryConnect();
	const policy = policyOrDefault(db);
	if (stored && endedSince(services, db, policy, stored)) {
		stored = null;
	}
	if (stored) {
		services.get(ACTIVITY).seen(stored.user.email ?? stored.accountKey);
	}

	event.locals.session = stored
		? {
				user: stored.user,
				accountKey: stored.accountKey,
				backend: stored.backend?.url ?? null,
				trusted: isDefaultBackend(stored.backend, policy),
			}
		: null;
	// One profile per account (see `ensureSingleProfile`): always the main one.
	event.locals.profileId = stored ? MAIN_PROFILE : null;
	event.locals.accessExpired = accessExpired(services, stored);
	event.locals.nuvio = session.createNuvioClient(
		event.fetch,
		stored,
		services.get(BUILT_IN_BACKEND),
	);

	try {
		holdForMaintenance(event, db, stored);
		const response = await resolve(event);
		applySecurityHeaders(response.headers);
		if (isBrowserCacheable(event, response.status)) {
			response.headers.set("cache-control", "private, max-age=900");
			response.headers.append("vary", "Cookie");
		}
		// Data and remote requests are logged only when slow: a page that waits
		// on one is otherwise invisible in the log.
		if (
			!isLogNoise(event) ||
			performance.now() - startedAt >= SLOW_REQUEST_MS
		) {
			logAccess(services, event, response.status, startedAt);
		}
		return response;
	} finally {
		// Drops this request's scoped instances; the process-wide singletons on
		// the parent container are untouched.
		services.dispose();
	}
};

// Locale first, so everything below (and the render) runs in the visitor's
// language.
/** `NUVIO_ALLOW_CUSTOM_BACKENDS` is a starting point: an admin's own choice on /admin wins. */
export const init: ServerInit = async () => {
	if (NUVIO_ADMIN_PORT !== null) {
		startAdminPort(NUVIO_ADMIN_PORT, dev, (message, meta) =>
			hooksLogger().info(message, meta),
		);
	}
	const db = serverServices.get(DATABASE).tryConnect();
	if (db && NUVIO_ALLOW_CUSTOM_BACKENDS) {
		allowCustomBackendsUnlessSet(db);
	}
	if (db) {
		await seedBuiltInAccount();
		// Orders left unsettled across a restart (its webhook may have been
		// lost) are asked about now, then every few minutes.
		const payments = serverServices.get(PAYMENTS);
		payments.watch();
		void payments.recheck();
	}
};

export const handle = sequence(i18nHandle, appHandle);

// The adapter emits it on SIGTERM / SIGINT once in-flight requests are done
// (or cut off at `SHUTDOWN_TIMEOUT`): let background syncs finish, then close
// SQLite. Not under `vite dev`, which never emits it and re-imports this file.
if (!dev) {
	process.on("sveltekit:shutdown", async (reason: string) => {
		hooksLogger().info("Shutting down", { reason });
		await serverServices.shutdown();
	});
}
