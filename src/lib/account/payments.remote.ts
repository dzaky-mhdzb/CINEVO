import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { APP_NAME } from "#lib/core/brand.js";
import { m } from "#lib/i18n/index.js";
import { RATE_LIMITER } from "#lib/services/index.js";
import {
	PAYMENTS,
	type VoucherRefusal,
} from "#lib/services/payments.service.js";
import { NUVIO_PUBLIC_URL } from "$app/env/private";
import { resolve } from "$app/paths";
import { command, getRequestEvent, query } from "$app/server";

// A checkout is an order and a call to the gateway: plenty for a person.
const CHECKOUTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

/** The signed-in account on this server's own backend, or a 404. */
function buyer() {
	const { locals } = getRequestEvent();
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	if (!(locals.session && builtIn.ownsSession(locals))) {
		error(404, m.error_not_found());
	}
	const user = builtIn.user(locals.session.user.id);
	if (!user) {
		error(404, m.error_not_found());
	}
	return { locals, user };
}

type Checkout = { ok: true; url: string } | { ok: false; message: string };

const order = v.object({
	packageId: v.pipe(v.string(), v.nonEmpty(), v.maxLength(40)),
	voucher: v.optional(
		v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(64))),
		null,
	),
});

const VOUCHER_PROBLEMS: Record<VoucherRefusal, () => string> = {
	voucher: m.voucher_invalid,
	voucher_days: m.payments_voucher_days,
	voucher_expired: m.voucher_expired,
	voucher_full: m.voucher_used_up,
	voucher_used: m.voucher_already_used,
};

function isVoucherRefusal(reason: string): reason is VoucherRefusal {
	return Object.hasOwn(VOUCHER_PROBLEMS, reason);
}

function voucherProblem(reason: VoucherRefusal): string {
	return VOUCHER_PROBLEMS[reason]();
}

type Priced =
	| {
			ok: true;
			price: number;
			amount: number;
			voucher: { code: string; percent: number } | null;
	  }
	| { ok: false; message: string };

/**
 * What a package will cost, with a discount code applied: the popup's total
 * before anything is ordered. Throttled with redeeming, as both try codes.
 */
export const pricePackage = command(order, ({ packageId, voucher }): Priced => {
	const { locals, user } = buyer();
	if (
		voucher &&
		!locals.services
			.get(RATE_LIMITER)
			.attempt(`voucher:${user.id}`, CHECKOUTS, WINDOW_MS)
	) {
		return { ok: false, message: m.voucher_too_many() };
	}
	const quote = locals.services
		.get(PAYMENTS)
		.quote(user.id, packageId, voucher || null);
	if (quote.ok) {
		return quote;
	}
	return {
		ok: false,
		message:
			quote.reason === "package"
				? m.payments_package_gone()
				: voucherProblem(quote.reason),
	};
});

/** Starts paying for a package: the URL of BinderPay's checkout. */
export const buyPackage = command(
	order,
	async ({ packageId, voucher }): Promise<Checkout> => {
		const { locals, user } = buyer();
		// An account with no end has nothing to extend.
		if (user.isAdmin || user.expiresAt === null) {
			return { ok: false, message: m.payments_unlimited() };
		}
		// Free for now: nothing to pay for, and days bought would run unused.
		if (!locals.services.get(BUILT_IN_BACKEND).paymentRequired()) {
			return { ok: false, message: m.payments_free() };
		}
		if (
			!locals.services
				.get(RATE_LIMITER)
				.attempt(`checkout:${user.id}`, CHECKOUTS, WINDOW_MS)
		) {
			return { ok: false, message: m.payments_too_many() };
		}
		const origin = NUVIO_PUBLIC_URL ?? getRequestEvent().url.origin;
		const outcome = await locals.services.get(PAYMENTS).checkout(
			{ userId: user.id, email: user.email },
			{ packageId, voucher: voucher || null },
			{
				redirect: `${origin}${resolve("account")}`,
				callback: `${origin}/api/payments/binderpay`,
			},
			(days) => m.payments_order_title({ app: APP_NAME, count: days }),
		);
		if (outcome.ok) {
			return { ok: true, url: outcome.paymentUrl };
		}
		if (isVoucherRefusal(outcome.reason)) {
			return { ok: false, message: voucherProblem(outcome.reason) };
		}
		return {
			ok: false,
			message:
				outcome.reason === "package"
					? m.payments_package_gone()
					: m.payments_unavailable(),
		};
	},
);

/** One of the signed-in account's orders, as BinderPay has it now. */
export const paymentStatus = query(
	v.pipe(v.string(), v.nonEmpty(), v.maxLength(64)),
	async (orderId) => {
		const { locals, user } = buyer();
		const order = await locals.services
			.get(PAYMENTS)
			.orderFor(orderId, user.id);
		return order
			? { status: order.status, days: order.days, amount: order.amount }
			: null;
	},
);
