import * as v from "valibot";
import { bodyOf, refuse, reply } from "#lib/app-api/respond.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { RATE_LIMITER } from "#lib/services/index.js";
import type { RequestHandler } from "./$types";

// The same budget as the site's own form, under the same key.
const ATTEMPTS = 10;
const WINDOW_MS = 15 * 60 * 1000;

const schema = v.object({
	code: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(64)),
});

/** Adds a voucher's days to the signed-in account. */
export const POST: RequestHandler = async ({ locals, request }) => {
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	if (!(locals.session && builtIn.ownsSession(locals))) {
		return refuse(401, "signed_out");
	}
	const body = await bodyOf(request, schema);
	if (!body) {
		return refuse(400, "invalid");
	}
	const userId = locals.session.user.id;
	if (
		!locals.services
			.get(RATE_LIMITER)
			.attempt(`voucher:${userId}`, ATTEMPTS, WINDOW_MS)
	) {
		return refuse(429, "throttled");
	}
	const outcome = builtIn.vouchers.redeem(userId, body.code);
	return outcome.ok
		? reply({ days: outcome.days, expiresAt: outcome.expiresAt })
		: refuse(400, outcome.reason);
};
