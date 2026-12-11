import { error, invalid, redirect } from "@sveltejs/kit";
import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { m } from "#lib/i18n/index.js";
import { RATE_LIMITER } from "#lib/services/index.js";
import { resolve } from "$app/paths";
import { form, getRequestEvent } from "$app/server";
import { DEVICE_LINKS } from "./tokens.ts";

const APPROVALS_PER_ACCOUNT = 20;
const APPROVAL_WINDOW_MS = 15 * 60 * 1000;

const codeSchema = v.object({
	code: v.pipe(v.string(), v.trim(), v.maxLength(32)),
});

/** A phone signed in to this server approves the code a TV or computer shows. */
export const approveDevice = form(codeSchema, ({ code }) => {
	const { locals } = getRequestEvent();
	const session = locals.session;
	if (!session) {
		error(401, m.link_error_signed_out());
	}
	if (!locals.services.get(BUILT_IN_BACKEND).ownsSession(locals)) {
		invalid(m.link_error_backend());
	}
	if (
		!locals.services
			.get(RATE_LIMITER)
			.attempt(
				`device-link-approve:${session.accountKey}`,
				APPROVALS_PER_ACCOUNT,
				APPROVAL_WINDOW_MS,
			)
	) {
		invalid(m.link_error_throttled());
	}
	const approved = locals.services.get(DEVICE_LINKS).approve(code, {
		userId: session.user.id,
		email: session.user.email ?? "",
	});
	if (!approved) {
		invalid(m.link_error_expired());
	}
	redirect(303, `${resolve("link")}?done=approved`);
});

/** Turns a code down: the device stops waiting and shows a new one. */
export const denyDevice = form(codeSchema, ({ code }) => {
	const { locals } = getRequestEvent();
	if (!locals.session) {
		error(401, m.link_error_signed_out());
	}
	locals.services.get(DEVICE_LINKS).deny(code);
	redirect(303, `${resolve("link")}?done=denied`);
});
