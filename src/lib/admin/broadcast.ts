import type { ManagedUser } from "#lib/backend/handler.js";
import { LOCAL_EMAIL_DOMAIN } from "#lib/core/brand.js";
import type { EmailContent } from "#lib/notifications/email.js";
import type { MailFailure } from "#lib/notifications/smtp.js";

/** Who an email to members goes to. Suspended accounts never get one. */
export const BROADCAST_AUDIENCES = ["all", "active", "expired"] as const;
export type BroadcastAudience = (typeof BROADCAST_AUDIENCES)[number];

/** What sending an email to members came to. */
export type BroadcastOutcome =
	| { ok: true; test: true; to: string }
	| { ok: true; test: false; total: number }
	| { ok: false; code: MailFailure }
	| { ok: false; message: string };

export const BROADCAST_SUBJECT_MAX = 200;
export const BROADCAST_BODY_MAX = 10_000;

/** A bare-username account (`name@cinevo.local`) has no mailbox to write to. */
export function hasMailbox(email: string): boolean {
	return !email.toLowerCase().endsWith(`@${LOCAL_EMAIL_DOMAIN}`);
}

/** The addresses an email to `audience` goes to. */
export function broadcastRecipients(
	users: readonly Pick<ManagedUser, "email" | "status">[],
	audience: BroadcastAudience,
): string[] {
	return users
		.filter(
			(user) =>
				hasMailbox(user.email) &&
				user.status !== "suspended" &&
				(audience === "all" || user.status === audience),
		)
		.map((user) => user.email);
}

/**
 * The admin's plain text as an email: a blank line starts a paragraph, a
 * single line break stays one. Everything is escaped by `emailHtml`.
 */
export function broadcastContent(message: {
	subject: string;
	body: string;
	/** The site's public origin: the logo, the top line and the button. */
	site: string;
	action: string;
	footnote: string;
}): EmailContent {
	const paragraphs = message.body
		.replaceAll("\r\n", "\n")
		.split(/\n[ \t]*\n/)
		.map((paragraph) => paragraph.trim())
		.filter((paragraph) => paragraph !== "");
	return {
		preview: (paragraphs[0] ?? message.subject)
			.replaceAll("\n", " ")
			.slice(0, 140),
		site: message.site,
		heading: message.subject,
		paragraphs,
		action: { label: message.action, url: message.site },
		footnote: message.footnote,
	};
}
