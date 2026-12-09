import { invalid } from "@sveltejs/kit";
import * as v from "valibot";
import {
	addToAllowlist,
	removeFromAllowlist,
	setLocked,
} from "#lib/admin/admin-data.js";
import { adminTabSearch } from "#lib/admin/tabs.js";
import { APP_NAME } from "#lib/core/brand.js";
import { m } from "#lib/i18n/index.js";
import {
	type EmailContent,
	emailHtml,
	emailText,
} from "#lib/notifications/email.js";
import { passwordChange, smtpSettingsSchema } from "#lib/notifications/smtp.js";
import { sitePort, siteUrl } from "#lib/server/admin-port.js";
import { requireAdmin } from "#lib/server/guards.js";
import { ADMIN_NOTIFICATIONS } from "#lib/services/admin-notifier.service.js";
import { DATABASE, LOGGER } from "#lib/services/index.js";
import { MAILER_SERVICE } from "#lib/services/mailer.service.js";
import { dev } from "$app/env";
import { NUVIO_ADMIN_PORT, NUVIO_PUBLIC_URL } from "$app/env/private";
import { resolve } from "$app/paths";
import { form } from "$app/server";

// Every one of these re-checks `requireAdmin()`. The page guard only protects
// the page: a remote function is its own endpoint and is reachable directly.

export const setInstanceLock = form(
	v.object({ locked: v.picklist(["on", "off"]) }),
	(data) => {
		const { email, event } = requireAdmin();
		const services = event.locals.services;
		const locked = data.locked === "on";
		setLocked(services.get(DATABASE).connect(), locked);
		services
			.get(LOGGER)
			.warn(`Instance ${locked ? "locked" : "unlocked"}`, { by: email });
	},
);

export const allowEmail = form(
	v.object({
		email: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty(() => m.admin_error_email_required()),
			v.email(() => m.common_email_invalid()),
		),
	}),
	(data) => {
		const { email, event } = requireAdmin();
		addToAllowlist(
			event.locals.services.get(DATABASE).connect(),
			data.email,
			email,
		);
	},
);

export const revokeEmail = form(
	v.object({ email: v.pipe(v.string(), v.nonEmpty()) }),
	(data) => {
		const { email, event } = requireAdmin();
		if (data.email.trim().toLowerCase() === email.toLowerCase()) {
			invalid(m.admin_error_remove_self());
		}
		removeFromAllowlist(
			event.locals.services.get(DATABASE).connect(),
			data.email,
		);
	},
);

export const saveSmtpSettings = form(smtpSettingsSchema, (data) => {
	const { email, event } = requireAdmin();
	const services = event.locals.services;
	services.get(MAILER_SERVICE).save(
		{
			host: data.host,
			port: data.port,
			security: data.security,
			username: data.username,
			from: data.from,
		},
		passwordChange(data),
	);
	services.get(LOGGER).warn("SMTP settings changed", { by: email });
});

const EMAIL = v.pipe(v.string(), v.email());

/** The site's public origin, as seen from the dashboard (which may sit on a host of its own). */
function siteOrigin(admin: URL): string {
	if (NUVIO_PUBLIC_URL) {
		return new URL(NUVIO_PUBLIC_URL).origin;
	}
	return NUVIO_ADMIN_PORT === null
		? admin.origin
		: new URL(siteUrl(admin, sitePort(dev))).origin;
}

export const sendTestEmail = form(
	v.object({
		// Empty: the acting admin's own address, which may not take mail
		// (a seeded `name@cinevo.local` account).
		to: v.optional(
			v.pipe(
				v.string(),
				v.trim(),
				v.check(
					(value) => value === "" || v.is(EMAIL, value),
					() => m.common_email_invalid(),
				),
			),
			"",
		),
	}),
	async (data) => {
		const { email, event } = requireAdmin();
		const content: EmailContent = {
			preview: `Your ${APP_NAME} server can send email.`,
			topic: "Admin",
			site: siteOrigin(event.url),
			heading: "SMTP works",
			paragraphs: [
				`This is a test email from your ${APP_NAME} server. Admin notifications will reach you the same way.`,
			],
			action: {
				label: "Open the admin page",
				url: `${event.url.origin}${resolve("admin")}${adminTabSearch("notifications")}`,
			},
			footnote: `Sent from the Settings tab of your ${APP_NAME} server's admin page.`,
		};
		return await event.locals.services.get(MAILER_SERVICE).deliver({
			to: data.to || email,
			subject: `${APP_NAME}: test email`,
			text: emailText(content),
			html: emailHtml(content),
		});
	},
);

export const markNotificationRead = form(
	v.object({ id: v.pipe(v.string(), v.toNumber(), v.integer()) }),
	(data) => {
		const { email, event } = requireAdmin();
		event.locals.services.get(ADMIN_NOTIFICATIONS).markRead(email, data.id);
	},
);

export const markAllNotificationsRead = form(v.object({}), () => {
	const { email, event } = requireAdmin();
	event.locals.services.get(ADMIN_NOTIFICATIONS).markAllRead(email);
});

export const setNotificationEmail = form(
	v.object({ enabled: v.picklist(["on", "off"]) }),
	(data) => {
		const { email, event } = requireAdmin();
		event.locals.services
			.get(ADMIN_NOTIFICATIONS)
			.setEmailEnabled(email, data.enabled === "on");
	},
);
