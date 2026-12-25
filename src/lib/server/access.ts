import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { PAYMENTS } from "#lib/services/payments.service.js";

/**
 * An account on the built-in backend has an access period (null: none ends),
 * and packages to buy more watch time when the gateway is set up and the
 * account has an end to extend. Any other backend's accounts have neither.
 * While the admin runs the service for free (`paymentRequired` off), nothing
 * is sold and no period locks anyone out.
 */
export function accessOf(locals: App.Locals, userId: string) {
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	const managed = builtIn.ownsSession(locals) ? builtIn.user(userId) : null;
	if (!managed) {
		return { access: null, packages: [] };
	}
	const paymentRequired = builtIn.paymentRequired();
	const payments = locals.services.get(PAYMENTS);
	return {
		access: {
			expiresAt: managed.isAdmin ? null : managed.expiresAt,
			expired: paymentRequired && managed.status === "expired",
			free: !paymentRequired,
			// Signed up with no trial and no voucher yet: access that ended
			// as it started.
			neverActive:
				!managed.isAdmin &&
				managed.expiresAt !== null &&
				managed.expiresAt <= managed.createdAt,
		},
		packages:
			paymentRequired &&
			!managed.isAdmin &&
			managed.expiresAt !== null &&
			payments.enabled()
				? payments.packages()
				: [],
	};
}
