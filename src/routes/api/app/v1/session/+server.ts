import * as v from "valibot";
import { bodyOf, refuse, reply } from "#lib/app-api/respond.js";
import { sessionView } from "#lib/app-api/session.js";
import { toLoginEmail } from "#lib/core/brand.js";
import { NuvioApiError } from "#lib/nuvio/index.js";
import { appSignIn } from "#lib/server/app-sign-in.js";
import { SESSION } from "#lib/services/index.js";
import type { RequestHandler } from "./$types";

const credentials = v.object({
	email: v.pipe(
		v.string(),
		v.trim(),
		v.nonEmpty(),
		v.maxLength(320),
		v.transform(toLoginEmail),
	),
	password: v.pipe(v.string(), v.nonEmpty(), v.maxLength(1024)),
});

export const GET: RequestHandler = async ({ fetch, locals }) => {
	const view = await sessionView(locals, fetch);
	return view ? reply(view) : refuse(401, "signed_out");
};

/** Signs in; the session is the cookie the answer sets. */
export const POST: RequestHandler = async (event) => {
	const given = await bodyOf(event.request, credentials);
	if (!given) {
		return refuse(400, "credentials");
	}
	const refusal = await appSignIn(event, given);
	if (refusal) {
		return refuse(refusal === "throttled" ? 429 : 403, refusal);
	}
	return reply({ ok: true });
};

export const DELETE: RequestHandler = async ({ locals }) => {
	try {
		await locals.nuvio.signOut();
	} catch (error) {
		if (!(error instanceof NuvioApiError)) {
			throw error;
		}
	}
	locals.services.get(SESSION).clear();
	return reply({ ok: true });
};
