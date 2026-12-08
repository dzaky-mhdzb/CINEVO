import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import {
	MAX_PACKAGE_DAYS,
	MAX_PACKAGES,
	MAX_PRICE,
} from "#lib/payments/packages.js";
import { requireAdmin } from "#lib/server/guards.js";
import { PAYMENTS } from "#lib/services/payments.service.js";
import { command } from "$app/server";

const whole = (max: number) =>
	v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(max));

/** The whole list, as the editor has it; checked again by the service. */
export const savePackages = command(
	v.object({
		packages: v.pipe(
			v.array(
				v.object({
					id: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(40))),
					days: whole(MAX_PACKAGE_DAYS),
					price: whole(MAX_PRICE),
					discountPrice: v.nullable(whole(MAX_PRICE)),
				}),
			),
			v.maxLength(MAX_PACKAGES),
		),
	}),
	({ packages }) => {
		const { event } = requireAdmin();
		const saved = event.locals.services.get(PAYMENTS).savePackages(packages);
		return saved.ok
			? { ok: true as const, packages: saved.packages }
			: { ok: false as const, problem: saved.problem };
	},
);

/**
 * The BinderPay partner id and mode. `privateKey`: a pasted PEM, "generate"
 * for a pair made on this server, or null to keep the current key.
 */
export const saveGateway = command(
	v.object({
		partnerId: v.pipe(v.string(), v.trim(), v.maxLength(64)),
		production: v.boolean(),
		privateKey: v.nullable(v.pipe(v.string(), v.maxLength(8192))),
	}),
	({ partnerId, production, privateKey }) => {
		const { event } = requireAdmin();
		const payments = event.locals.services.get(PAYMENTS);
		const saved = payments.saveGateway({
			partnerId,
			production,
			privateKey:
				privateKey === null || privateKey.trim() === "" ? null : privateKey,
		});
		return { ok: saved, gateway: payments.gatewaySettings() };
	},
);

/**
 * On, the service is paid: a run-out access period locks the account out and
 * packages are on sale. Off, it is free for everyone.
 */
export const setPaymentRequired = command(
	v.object({ required: v.boolean() }),
	({ required }) => {
		const { event } = requireAdmin();
		const builtIn = event.locals.services.get(BUILT_IN_BACKEND);
		builtIn.setPaymentRequired(required);
		return { required: builtIn.paymentRequired() };
	},
);
