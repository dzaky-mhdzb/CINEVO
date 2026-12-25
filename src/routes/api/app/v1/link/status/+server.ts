import * as v from "valibot";
import { bodyOf, reply } from "#lib/app-api/respond.js";
import { claimDeviceLink } from "#lib/server/device-sign-in.js";
import type { RequestHandler } from "./$types";

const schema = v.object({ secret: v.pipe(v.string(), v.maxLength(128)) });

export const POST: RequestHandler = async ({ locals, request }) => {
	const body = await bodyOf(request, schema);
	return reply({ state: claimDeviceLink(locals, body?.secret) });
};
