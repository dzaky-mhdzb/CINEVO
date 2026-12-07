import { randomBytes, timingSafeEqual } from "node:crypto";
import process from "node:process";

/**
 * The admin dashboard on a port of its own (`NUVIO_ADMIN_PORT`).
 *
 * The same process answers both ports: the admin port is a small proxy in
 * front of the site's own listener that marks each request it forwards with a
 * secret only this process knows. The site serves `/admin` and the admin
 * remote functions only to a marked request, so the dashboard can't be
 * reached through the site's port, and the two share one database and one
 * set of caches (an addon the admin changes reaches users at once).
 */
const GATE_HEADER = "x-cinevo-admin-gate";
const GATE = Buffer.from(randomBytes(32).toString("base64url"));

/** Whether the admin port forwarded this request; a copied header is no match. */
export function viaAdminPort(request: Request): boolean {
	const presented = request.headers.get(GATE_HEADER);
	if (presented === null) {
		return false;
	}
	const bytes = Buffer.from(presented);
	return bytes.length === GATE.length && timingSafeEqual(bytes, GATE);
}

/**
 * Paths the admin port serves; anything else goes to the dashboard. Its sign-in
 * is its own (`/admin/login`), never the site's `/auth` pages. `/offline` is
 * the shell the service worker caches at install: redirected, it would cache
 * the sign-in page in its place.
 */
export function servedOnAdminPort(pathname: string): boolean {
	return (
		pathname === "/admin" ||
		pathname.startsWith("/admin/") ||
		pathname === "/offline" ||
		pathname.startsWith("/offline/") ||
		pathname.startsWith("/_app/") ||
		// Root files: the favicon, logos, manifest, service worker.
		/^\/[^/]+\.[a-z0-9]+$/i.test(pathname)
	);
}

export function isAdminPath(pathname: string): boolean {
	return pathname === "/admin" || pathname.startsWith("/admin/");
}

/**
 * The dashboard's URL as seen from a page on the site: its public origin when
 * it has a host of its own (behind a tunnel or proxy), else the site's host on
 * the admin port.
 */
export function adminUrl(
	site: URL,
	port: number,
	publicOrigin: string | null = null,
): string {
	if (publicOrigin !== null) {
		return `${publicOrigin}/admin`;
	}
	return `${site.protocol}//${site.hostname}:${port}/admin`;
}

/**
 * The site's home as seen from the dashboard: the site's public origin when
 * one is set, else the dashboard's host on the site's port.
 */
export function siteUrl(
	admin: URL,
	port: number,
	publicOrigin: string | null = null,
): string {
	if (publicOrigin !== null) {
		return `${publicOrigin}/`;
	}
	return `${admin.protocol}//${admin.hostname}:${port}/`;
}

/** The site's own port: the adapter's `PORT`, or SvelteKit's defaults. */
export function sitePort(dev: boolean): number {
	const value = Number(process.env.PORT);
	if (Number.isInteger(value) && value > 0) {
		return value;
	}
	return dev ? 5173 : 3000;
}

/**
 * Starts the admin listener. The `Host` header goes through as the browser
 * sent it, so the site builds its URLs (and checks form origins) for the
 * admin port. Compression is left to no one: a body fetch decoded must not
 * keep its `content-encoding`.
 */
export function startAdminPort(
	port: number,
	dev: boolean,
	log: (message: string, meta: Record<string, unknown>) => void,
): void {
	const target = `http://127.0.0.1:${sitePort(dev)}`;
	globalThis.Bun.serve({
		port,
		hostname: process.env.HOST || "0.0.0.0",
		idleTimeout: 120,
		fetch(request) {
			const url = new URL(request.url);
			const headers = new Headers(request.headers);
			headers.set(GATE_HEADER, GATE.toString());
			headers.delete("accept-encoding");
			return fetch(`${target}${url.pathname}${url.search}`, {
				method: request.method,
				headers,
				body:
					request.method === "GET" || request.method === "HEAD"
						? undefined
						: request.body,
				redirect: "manual",
				// Streams a request body through without buffering it.
				duplex: "half",
			} as RequestInit);
		},
	});
	log("Admin dashboard listening", { port, site: target });
}
