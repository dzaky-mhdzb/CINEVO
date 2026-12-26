/**
 * Pieces of the home page's continue-watching row shared by the load
 * (`watch-data.ts`) and the page, which rebuilds the row from the sync store.
 */

import type { ProgressRecord } from "#lib/sync/types.js";
import { watchedToEnd } from "#lib/sync/write-batch.js";
import type { ResumeRow } from "./watch-data.ts";

/** How many cards the row shows. The load names this many titles: a card past
 *  its cut has nothing to show for a name but its content id. */
export const CONTINUE_WATCHING_LIMIT = 20;

/**
 * The first real name among `candidates`, else the content id. "Still the
 * content id" is what an unresolved name looks like (the load and locally
 * logged history both fall back to it), so it never shadows a real one.
 */
export function resumeName(
	id: string,
	...candidates: Array<string | null | undefined>
): string {
	return candidates.find((name) => name && name !== id) ?? id;
}

/** Where a title was left, newest first, whether or not it was finished. */
function latestPerTitle(
	progress: readonly ProgressRecord[],
): Map<string, ProgressRecord> {
	const latest = new Map<string, ProgressRecord>();
	for (const row of progress) {
		const known = latest.get(row.contentId);
		if (
			row.duration > 60_000 &&
			(!known || row.lastWatched > known.lastWatched)
		) {
			latest.set(row.contentId, row);
		}
	}
	return latest;
}

/** The card for a title still being watched, dressed from the load's own. */
function liveCard(row: ProgressRecord, loaded: ResumeRow | undefined) {
	return {
		id: row.contentId,
		type: row.contentType,
		name: loaded?.name ?? row.contentId,
		poster: loaded?.poster ?? null,
		background: loaded?.background ?? null,
		logo: loaded?.logo ?? null,
		videoId: row.videoId,
		season: row.season,
		episode: row.episode,
		episodeTitle: loaded?.videoId === row.videoId ? loaded.episodeTitle : null,
		progress: row.position / row.duration,
		remainingMs: Math.max(0, row.duration - row.position),
		lastWatched: row.lastWatched,
	} satisfies ResumeRow;
}

/**
 * The continue-watching row from the load's cards and the sync store's
 * progress, whichever knows more recently where each title was left : the
 * store hears what another device (the app, say) plays while the page is open,
 * and the load is newer than a store that has yet to catch up. Most recently
 * watched first, as the load and the app order it : a series whose episode was
 * just finished leads with its next one.
 *
 * `behind` is a title watched since the load ran that only a new load can show
 * as it should : the episode after a finished one, a name. `asOf` is the
 * newest progress that load saw.
 */
export function mergeResume(
	loaded: readonly ResumeRow[],
	progress: readonly ProgressRecord[],
	asOf: number,
): { cards: ResumeRow[]; behind: string | null } {
	const cards = new Map(loaded.map((card) => [card.id, card]));
	let behind: ProgressRecord | null = null;
	for (const row of latestPerTitle(progress).values()) {
		const card = cards.get(row.contentId);
		// A card cached before cards carried the time is older than anything.
		if (card && (card.lastWatched ?? 0) >= row.lastWatched) {
			continue;
		}
		const finished = watchedToEnd(row);
		if (finished) {
			cards.delete(row.contentId);
		} else {
			cards.set(row.contentId, liveCard(row, card));
		}
		const incomplete = finished
			? row.contentType === "series"
			: card?.videoId !== row.videoId;
		if (
			incomplete &&
			row.lastWatched > Math.max(asOf, behind?.lastWatched ?? 0)
		) {
			behind = row;
		}
	}
	return {
		cards: [...cards.values()].sort(
			(a, b) => (b.lastWatched ?? 0) - (a.lastWatched ?? 0),
		),
		behind: behind && `${behind.videoId}@${behind.lastWatched}`,
	};
}
