import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import type { RedeemRefusal } from "#lib/backend/vouchers.js";
import { m } from "#lib/i18n/index.js";
import { RATE_LIMITER } from "#lib/services/index.js";
import { command, getRequestEvent } from "$app/server";

// Codes are 60 bits: the limit is for a typo-prone hand, not the arithmetic.
const ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

type Outcome =
	| { ok: true; days: number; expiresAt: number }
	| { ok: false; message: string };

const REFUSALS: Record<RedeemRefusal, () => string> = {
	invalid: m.voucher_invalid,
	expired: m.voucher_expired,
	full: m.voucher_used_up,
	used: m.voucher_already_used,
	unlimited: m.voucher_unlimited,
	discount: m.voucher_discount,
};

/** Adds a voucher's days to the signed-in account's access period. */
export const redeemVoucher = command(
	v.object({
		code: v.pipe(
			v.string(),
			v.trim(),
			v.nonEmpty(() => m.voucher_required()),
			v.maxLength(64),
		),
	}),
	({ code }): Outcome => {
		const { locals } = getRequestEvent();
		const builtIn = locals.services.get(BUILT_IN_BACKEND);
		if (!(locals.session && builtIn.ownsSession(locals))) {
			error(404, m.error_not_found());
		}
		const userId = locals.session.user.id;
		if (
			!locals.services
				.get(RATE_LIMITER)
				.attempt(`voucher:${userId}`, ATTEMPTS, WINDOW_MS)
		) {
			return { ok: false, message: m.voucher_too_many() };
		}
		const outcome = builtIn.vouchers.redeem(userId, code);
		if (outcome.ok) {
			return outcome;
		}
		return { ok: false, message: REFUSALS[outcome.reason]() };
	},
);
