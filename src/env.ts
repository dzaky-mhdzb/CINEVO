import { defineEnvVars } from "@sveltejs/kit/env";
import {
	LOG_FORMATS,
	LOG_LEVELS,
	type LogFormat,
	type LogLevel,
} from "#lib/services/logger.service.js";

const defaults = {
	adminEmails: "",
	dataDir: "data",
	logFormat: "console",
	// Empty, not "info": services/server.ts picks debug in dev, info otherwise.
	logLevel: "",
	sessionSecret: "",
};

const MIN_SESSION_SECRET_LENGTH = 32;

/**
 * Explicitly declared environment variables (`experimental.explicitEnvironmentVariables`
 * in vite.config.ts). Only what is declared here is readable from
 * `$app/env/private`, and each name is its own export from that module.
 *
 * All are optional with a default: the admin surface is opt-in (an instance
 * with no `NUVIO_ADMIN_EMAILS` simply has no admin page), and the session
 * secret falls back to a generated file in the data directory.
 */
export const variables = defineEnvVars({
	NUVIO_ADMIN_EMAILS: {
		description:
			"Addresses allowed to reach /admin, comma or whitespace separated. Unset means nobody can.",
		schema: (value: string | undefined) => value ?? defaults.adminEmails,
	},
	NUVIO_ADMIN_PORT: {
		description:
			"A port of its own for the admin dashboard (e.g. 3001): /admin is then served there only, and not on the site's port. Unset means /admin on the site's port.",
		schema: (value: string | undefined) => {
			const trimmed = value?.trim() ?? "";
			if (trimmed === "") {
				return null;
			}
			const port = Number(trimmed);
			if (!Number.isInteger(port) || port < 1 || port > 65_535) {
				throw new Error(
					`Invalid NUVIO_ADMIN_PORT: ${value}. Use a port number, 1 to 65535.`,
				);
			}
			return port;
		},
	},
	NUVIO_PUBLIC_URL: {
		description:
			"The site's public address (e.g. https://cinevo.example), used for links in emails (password reset, email confirmation). Unset means the address the built-in backend was first set up on.",
		schema: (value: string | undefined) => {
			const trimmed = value?.trim() ?? "";
			if (trimmed === "") {
				return null;
			}
			const url = URL.canParse(trimmed) ? new URL(trimmed) : null;
			if (url?.protocol !== "http:" && url?.protocol !== "https:") {
				throw new Error(
					`Invalid NUVIO_PUBLIC_URL: ${value}. Use an http:// or https:// address.`,
				);
			}
			return url.origin;
		},
	},
	NUVIO_ADMIN_PUBLIC_URL: {
		description:
			"The admin dashboard's public address when it has a host of its own (e.g. https://admin.cinevo.example), used for the links between the site and the dashboard. Unset means the site's host on NUVIO_ADMIN_PORT.",
		schema: (value: string | undefined) => {
			const trimmed = value?.trim() ?? "";
			if (trimmed === "") {
				return null;
			}
			const url = URL.canParse(trimmed) ? new URL(trimmed) : null;
			if (url?.protocol !== "http:" && url?.protocol !== "https:") {
				throw new Error(
					`Invalid NUVIO_ADMIN_PUBLIC_URL: ${value}. Use an http:// or https:// address.`,
				);
			}
			return url.origin;
		},
	},
	NUVIO_GOOGLE_CLIENT_ID: {
		description:
			"The OAuth client ID of a Google Cloud 'Web application' client: with NUVIO_GOOGLE_CLIENT_SECRET, puts 'Continue with Google' on the sign-in and sign-up pages of the built-in backend. Its authorized redirect URI is <NUVIO_PUBLIC_URL>/auth/google/callback. Unset means no Google sign-in.",
		schema: (value: string | undefined) => value?.trim() ?? "",
	},
	NUVIO_GOOGLE_CLIENT_SECRET: {
		description:
			"The secret of the Google OAuth client in NUVIO_GOOGLE_CLIENT_ID. Unset means no Google sign-in.",
		schema: (value: string | undefined) => value?.trim() ?? "",
	},
	NUVIO_DATA_DIR: {
		description:
			"Directory holding the admin database (sign-in metrics + instance lock).",
		schema: (value: string | undefined) => value ?? defaults.dataDir,
	},
	NUVIO_SESSION_SECRET: {
		description:
			"Signs the session-id cookie and encrypts the Nuvio tokens stored in <NUVIO_DATA_DIR> (32+ characters); changing it signs everyone out. Unset means one is generated into <NUVIO_DATA_DIR>/session-secret on first boot.",
		schema: (value: string | undefined) => {
			if (value && value.length < MIN_SESSION_SECRET_LENGTH) {
				throw new Error(
					`NUVIO_SESSION_SECRET is too short: use at least ${MIN_SESSION_SECRET_LENGTH} characters (openssl rand -hex 32).`,
				);
			}
			return value || defaults.sessionSecret;
		},
	},
	NUVIO_LOG_FORMAT: {
		description:
			"Log output shape: 'console' (colorized, default) or 'json' (one object per line, for a log shipper).",
		schema: (value: string | undefined) => {
			if (value && !LOG_FORMATS.includes(value as LogFormat)) {
				throw new Error(
					`Invalid NUVIO_LOG_FORMAT: ${value}. Valid formats are: ${LOG_FORMATS.join(", ")}`,
				);
			}
			return (value || defaults.logFormat) as LogFormat;
		},
	},
	NUVIO_ALLOW_CUSTOM_BACKENDS: {
		description:
			"'true' lets anyone signing in use a backend of their own until an admin decides otherwise on /admin (the desktop app sets it). Unset means custom backends start off.",
		schema: (value: string | undefined) => value === "true",
	},
	NUVIO_DEFAULT_BACKEND: {
		description:
			"'builtin' makes this server's own backend the default on the first request, while no default is set, so the instance needs no Nuvio account to start. Unset means the official Nuvio API until an admin picks another on /admin.",
		schema: (value: string | undefined) => {
			const backend = value?.trim().toLowerCase() ?? "";
			if (backend !== "" && backend !== "builtin") {
				throw new Error(
					`Invalid NUVIO_DEFAULT_BACKEND: ${value}. The only value is 'builtin'.`,
				);
			}
			return backend;
		},
	},
	NUVIO_PINNED_ADDONS: {
		description:
			"Addon URLs (manifest or base), comma or whitespace separated, installed for every profile: always on, listed first, and impossible to remove. Only a starting point: once an admin saves the list in the dashboard's Addons tab, that list wins. Unset means none.",
		schema: (value: string | undefined) => {
			const urls = (value ?? "").split(/[\s,]+/).filter(Boolean);
			for (const [index, url] of urls.entries()) {
				// The position only: an addon URL's path often carries a debrid key.
				if (!(/^https?:\/\//i.test(url) && URL.canParse(url))) {
					throw new Error(
						`Invalid NUVIO_PINNED_ADDONS: entry ${index + 1} is not an http(s) URL.`,
					);
				}
			}
			return urls;
		},
	},
	NUVIO_SEED_ACCOUNT: {
		description:
			"'<username or email>:<password>' creates that account on the built-in backend at boot when it doesn't exist yet. A bare username stands for <username>@cinevo.local. Unset means no account is created.",
		schema: (value: string | undefined) => {
			const seed = value?.trim() ?? "";
			if (seed === "") {
				return null;
			}
			const split = seed.indexOf(":");
			if (split < 1 || split === seed.length - 1) {
				throw new Error(
					"Invalid NUVIO_SEED_ACCOUNT: use '<username or email>:<password>'.",
				);
			}
			return { login: seed.slice(0, split), password: seed.slice(split + 1) };
		},
	},
	NUVIO_DOWNLOADS_DIR: {
		description:
			"A folder this server downloads titles into for offline viewing, played back from there (the desktop app sets it to the system's videos folder). Unset means downloads stay in each browser's own storage.",
		schema: (value: string | undefined) => value?.trim() ?? "",
	},
	NUVIO_REDIS_URL: {
		description:
			"A Redis server (redis://[user:password@]host:port[/db], rediss:// for TLS) the server keeps its caches in, so they outlive a restart. Unset means they live in memory.",
		schema: (value: string | undefined) => value?.trim() ?? "",
	},
	NUVIO_SENTRY_DSN: {
		description:
			"Sentry DSN the browser reports uncaught client errors to (any Sentry-compatible ingest, e.g. Homerun's). Unset means client errors are only logged to the console.",
		public: true,
		schema: (value: string | undefined) => value?.trim() ?? "",
	},
	NUVIO_LOG_LEVEL: {
		description:
			"Minimum level to print. Unset means 'debug' in dev and 'info' in production.",
		schema: (value: string | undefined) => {
			if (value && !LOG_LEVELS.includes(value as LogLevel)) {
				throw new Error(
					`Invalid NUVIO_LOG_LEVEL: ${value}. Valid levels are: ${LOG_LEVELS.join(", ")}`,
				);
			}
			return (value || defaults.logLevel) as LogLevel | "";
		},
	},
});
