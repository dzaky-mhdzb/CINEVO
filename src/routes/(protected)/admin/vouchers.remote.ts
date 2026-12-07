import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { MAX_VOUCHER_BATCH, MAX_VOUCHER_DAYS } from "#lib/backend/vouchers.js";
import { requireAdmin } from "#lib/server/guards.js";
import { command } from "$app/server";

export const generateVouchers = command(
	v.object({
		count: v.pipe(
			v.number(),
			v.integer(),
			v.minValue(1),
			v.maxValue(MAX_VOUCHER_BATCH),
		),
		days: v.pipe(
			v.number(),
			v.integer(),
			v.minValue(1),
			v.maxValue(MAX_VOUCHER_DAYS),
		),
		note: v.pipe(v.string(), v.trim(), v.maxLength(120)),
	}),
	({ count, days, note }) => {
		const { event, email } = requireAdmin();
		return event.locals.services
			.get(BUILT_IN_BACKEND)
			.vouchers.generate(count, days, email, note === "" ? null : note);
	},
);

/** An unused code only: a used one stays as the record of who redeemed it. */
export const deleteVoucher = command(
	v.object({ code: v.pipe(v.string(), v.maxLength(64)) }),
	({ code }) => {
		const { event } = requireAdmin();
		return event.locals.services.get(BUILT_IN_BACKEND).vouchers.delete(code);
	},
);
