import * as v from "valibot";
import { MAX_FLUSH_WRITES } from "./types.ts";

/**
 * A batch of queued optimistic writes, as the browser's sync store
 * (`flushWrites`) and the Android app (`/api/app/v1/sync`) send it.
 */

const contentTypeSchema = v.picklist(["movie", "series"]);

function batchOf<T extends v.GenericSchema>(item: T) {
	return v.optional(v.pipe(v.array(item), v.maxLength(MAX_FLUSH_WRITES)), []);
}

export const writeBatchEntries = {
	libraryUpserts: batchOf(
		v.object({
			content_id: v.string(),
			content_type: contentTypeSchema,
			name: v.optional(v.string()),
			poster: v.optional(v.string()),
			background: v.optional(v.string()),
			description: v.optional(v.string()),
			release_info: v.optional(v.string()),
			imdb_rating: v.optional(v.number()),
			genres: v.optional(v.array(v.string())),
			added_at: v.number(),
		}),
	),
	libraryDeletes: batchOf(
		v.object({
			content_id: v.string(),
			content_type: contentTypeSchema,
			deleted_at: v.number(),
		}),
	),
	progressPushes: batchOf(
		v.object({
			content_id: v.string(),
			content_type: contentTypeSchema,
			video_id: v.string(),
			season: v.optional(v.number()),
			episode: v.optional(v.number()),
			position: v.number(),
			duration: v.number(),
			last_watched: v.number(),
		}),
	),
	progressDeletes: batchOf(
		v.object({ progress_key: v.string(), deleted_at: v.number() }),
	),
	historyDeletes: batchOf(
		v.object({
			content_id: v.string(),
			season: v.optional(v.number()),
			episode: v.optional(v.number()),
			deleted_at: v.number(),
		}),
	),
	historyRestores: batchOf(
		v.object({
			content_id: v.string(),
			content_type: contentTypeSchema,
			title: v.string(),
			season: v.optional(v.number()),
			episode: v.optional(v.number()),
			watched_at: v.number(),
			restored_at: v.number(),
		}),
	),
};

/** Whether a parsed batch is small enough to apply in one go. */
export function withinBatchLimit(
	batch: Record<keyof typeof writeBatchEntries, readonly unknown[]>,
): boolean {
	return (
		batch.libraryUpserts.length +
			batch.libraryDeletes.length +
			batch.progressPushes.length +
			batch.progressDeletes.length +
			batch.historyDeletes.length +
			batch.historyRestores.length <=
		MAX_FLUSH_WRITES
	);
}

/** Far enough in that Nuvio counts the video as watched. */
export function watchedToEnd(progress: {
	position: number;
	duration: number;
}): boolean {
	return progress.position >= progress.duration * 0.9;
}
