import * as v from "valibot";
import { bodyOf, refuse, reply } from "#lib/app-api/respond.js";
import { requireProfile } from "#lib/server/guards.js";
import {
	watchedToEnd,
	withinBatchLimit,
	writeBatchEntries,
} from "#lib/sync/write-batch.js";
import { localWrites } from "#lib/userdata/merge.js";
import { NUVIO_SYNC, USER_DATA_STORE } from "#lib/userdata/tokens.js";
import type { RequestHandler } from "./$types";

const schema = v.pipe(
	v.object(writeBatchEntries),
	v.check((batch) => withinBatchLimit(batch)),
);

/** Progress, library and history writes, like the browser's. Safe to retry. */
export const POST: RequestHandler = async ({ locals, request }) => {
	const { nuvio, profileId, accountKey } = requireProfile();
	const batch = await bodyOf(request, schema);
	if (!batch) {
		return refuse(400, "bad_request");
	}
	const sync = locals.services.get(NUVIO_SYNC);
	await sync.ensureImported(accountKey, profileId, nuvio);
	locals.services
		.get(USER_DATA_STORE)
		.applyWrites(accountKey, profileId, localWrites(batch, Date.now()));
	// After the writes, so a sync it starts carries them.
	if (batch.progressPushes.some(watchedToEnd)) {
		sync.finished(accountKey);
	} else {
		sync.touch(accountKey);
	}
	return reply({ ok: true });
};
