import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { MAX_VOUCHER_BATCH, MAX_VOUCHER_DAYS } from "#lib/backend/vouchers.js";
import { MAX_DISCOUNT_PERCENT } from "#lib/payments/packages.js";
import { requireAdmin } from "#lib/server/guards.js";
import { command } from "$app/server";

const whole = (max: number) =>
	v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(max));

/** Codes worth days of access, or a percent off one package at checkout. */
export const generateVouchers = command(
	v.object({
		count: v.pipe(
			v.number(),
			v.integer(),
			v.minValue(1),
			v.maxValue(MAX_VOUCHER_BATCH),
		),
		grant: v.variant("kind", [
			v.object({ kind: v.literal("days"), days: whole(MAX_VOUCHER_DAYS) }),
			v.object({
				kind: v.literal("discount"),
				percent: whole(MAX_DISCOUNT_PERCENT),
			}),
		]),
		note: v.pipe(v.string(), v.trim(), v.maxLength(120)),
	}),
	({ count, grant, note }) => {
		const { event, email } = requireAdmin();
		return event.locals.services
			.get(BUILT_IN_BACKEND)
			.vouchers.generate(
				count,
				grant.kind === "days" ? grant.days : { percent: grant.percent },
				email,
				note === "" ? null : note,
			);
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
