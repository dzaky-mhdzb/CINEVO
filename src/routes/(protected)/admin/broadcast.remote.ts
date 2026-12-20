import * as v from "valibot";
import {
	BROADCAST_AUDIENCES,
	BROADCAST_BODY_MAX,
	BROADCAST_SUBJECT_MAX,
	type BroadcastOutcome,
	broadcastContent,
	broadcastRecipients,
} from "#lib/admin/broadcast.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { APP_NAME } from "#lib/core/brand.js";
import { m } from "#lib/i18n/index.js";
import { emailHtml, emailText } from "#lib/notifications/email.js";
import { sitePort, siteUrl } from "#lib/server/admin-port.js";
import { requireAdmin } from "#lib/server/guards.js";
import { BROADCASTS } from "#lib/services/broadcast.service.js";
import { MAILER_SERVICE } from "#lib/services/mailer.service.js";
import { dev } from "$app/env";
import { NUVIO_ADMIN_PORT, NUVIO_PUBLIC_URL } from "$app/env/private";
import { command, getRequestEvent, query } from "$app/server";

// Every one of these re-checks `requireAdmin()`: a remote function is its own
// endpoint, reachable without the admin page's guard.

const EMAIL = v.pipe(v.string(), v.email());

const message = v.object({
	subject: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty(() => m.admin_broadcast_subject_required()),
		v.maxLength(BROADCAST_SUBJECT_MAX),
	),
	body: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty(() => m.admin_broadcast_body_required()),
		v.maxLength(BROADCAST_BODY_MAX),
	),
	audience: v.picklist(BROADCAST_AUDIENCES),
	/** Set: send only to this address (empty: the admin's own), as a preview. */
	testTo: v.optional(
		v.nullable(
			v.pipe(
				v.string(),
				v.trim(),
				v.check(
					(value) => value === "" || v.is(EMAIL, value),
					() => m.common_email_invalid(),
				),
			),
		),
		null,
	),
});

/** The site's public origin, as seen from the dashboard (which may sit on a host of its own). */
function siteOrigin(admin: URL): string {
	if (NUVIO_PUBLIC_URL) {
		return new URL(NUVIO_PUBLIC_URL).origin;
	}
	return NUVIO_ADMIN_PORT === null
		? admin.origin
		: new URL(siteUrl(admin, sitePort(dev))).origin;
}

/**
 * Emails members: a preview to one address (`testTo`), or everyone in
 * `audience`, sent in the background (follow it with `broadcastStatus`).
 */
export const sendBroadcast = command(
	message,
	async (input): Promise<BroadcastOutcome> => {
		const { email, event } = requireAdmin();
		const services = event.locals.services;
		const mailer = services.get(MAILER_SERVICE);
		if (mailer.settings() === null) {
			return { ok: false, code: "not_configured" };
		}
		const site = siteOrigin(event.url);
		// Worded now, in the admin's language: the sends outlive this request.
		const content = broadcastContent({
			subject: input.subject,
			body: input.body,
			site,
			action: m.admin_broadcast_email_action({ app: APP_NAME }),
			footnote: m.admin_broadcast_email_footnote({
				app: APP_NAME,
				site: new URL(site).host,
			}),
		});
		const mail = (to: string) => ({
			to,
			subject: input.subject,
			text: emailText(content),
			html: emailHtml(content),
		});

		if (input.testTo !== null) {
			const to = input.testTo || email;
			const result = await mailer.deliver(mail(to));
			return result.ok ? { ok: true, test: true, to } : result;
		}

		const recipients = broadcastRecipients(
			services.get(BUILT_IN_BACKEND).users(),
			input.audience,
		);
		const started = services
			.get(BROADCASTS)
			.start(recipients, input.subject, mail, email);
		if (started.ok) {
			return { ok: true, test: false, total: started.total };
		}
		return {
			ok: false,
			message:
				started.reason === "busy"
					? m.admin_broadcast_busy()
					: m.admin_broadcast_empty(),
		};
	},
);

/** The last email to members, while it sends and after. */
export const broadcastStatus = query(() => {
	requireAdmin();
	return getRequestEvent().locals.services.get(BROADCASTS).status();
});
