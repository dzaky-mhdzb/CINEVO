import { withoutPinned } from "#lib/addons/pinned.js";
import { pinnedAddons } from "#lib/addons/pinned-config.js";
import { invalidateRegistry } from "#lib/addons/server.js";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import {
	forgetCollections,
	normalizeCollections,
} from "#lib/collections/collections-data.js";
import type { NuvioClient, Profile } from "#lib/nuvio/index.js";
import { MAIN_PROFILE, toProfileInput } from "#lib/nuvio/profile.js";
import { forgetProfiles } from "#lib/nuvio/profiles-data.js";
import { CACHE, LOGGER } from "#lib/services/index.js";
import { NUVIO_SYNC, USER_DATA_STORE } from "./tokens.ts";

/** Slots `1..MAX` the backend clears on a replace that leaves them out. */
const MAX_PROFILES = 6;

/** The longest name a profile takes (`profileName`). */
const MAX_NAME = 30;

/** One merge per account at a time: two tabs loading at once would merge twice. */
const running = new Map<string, Promise<Profile[]>>();

/**
 * CINEVO has one profile per account: the main one, slot 1. An account with
 * none gets it, named after the account. One on the built-in backend with more
 * (made before the picker went) has the others folded into it once: their
 * library, progress and history (the newer copy of a title wins), addons and
 * collections, and then the other profiles are deleted.
 *
 * Another backend's account is a real Nuvio account whose other apps still
 * use those profiles, so nothing there is merged or deleted: slot 1 is used.
 *
 * Resolves the profiles as they now are. Throws when a step can't be reached;
 * the caller keeps the old list and the next load tries again, and every step
 * is safe to run twice.
 */
export function ensureSingleProfile(
	locals: App.Locals,
	nuvio: NuvioClient,
	profiles: Profile[],
): Promise<Profile[]> {
	const session = locals.session;
	if (!session) {
		return Promise.resolve(profiles);
	}
	const onBuiltIn = locals.services.get(BUILT_IN_BACKEND).ownsSession(locals);
	const needsMain = !profiles.some(
		(profile) => profile.profile_index === MAIN_PROFILE,
	);
	if (!(needsMain || (onBuiltIn && profiles.length > 1))) {
		return Promise.resolve(profiles);
	}
	const key = session.accountKey;
	const current = running.get(key);
	if (current !== undefined) {
		return current;
	}
	const run = settle(locals, nuvio, profiles, onBuiltIn).finally(() =>
		running.delete(key),
	);
	running.set(key, run);
	return run;
}

async function settle(
	locals: App.Locals,
	nuvio: NuvioClient,
	profiles: Profile[],
	onBuiltIn: boolean,
): Promise<Profile[]> {
	const session = locals.session;
	if (!session) {
		return profiles;
	}
	const accountKey = session.accountKey;
	const cache = locals.services.get(CACHE);
	const main = profiles.find(
		(profile) => profile.profile_index === MAIN_PROFILE,
	);

	if (!main) {
		// A fresh account, or (on another backend) one whose slot 1 was
		// deleted elsewhere: add it beside whatever is there.
		await nuvio.profiles.replace({
			p_client_max_profiles: MAX_PROFILES,
			p_profiles: [
				...profiles.map(toProfileInput),
				{
					profile_index: MAIN_PROFILE,
					name: defaultName(session.user.email, profiles[0]?.name),
					avatar_color_hex: profiles[0]?.avatar_color_hex ?? "#2563EB",
					avatar_id: profiles[0]?.avatar_id ?? null,
					avatar_url: profiles[0]?.avatar_url ?? null,
				},
			],
		});
		await forgetProfiles(cache, accountKey);
		const fresh = await nuvio.profiles.list();
		return onBuiltIn && fresh.length > 1
			? settle(locals, nuvio, fresh, onBuiltIn)
			: fresh;
	}

	const others = profiles.filter(
		(profile) => profile.profile_index !== MAIN_PROFILE,
	);
	const logger = locals.services.get(LOGGER).scoped("SingleProfile");
	const store = locals.services.get(USER_DATA_STORE);
	const sync = locals.services.get(NUVIO_SYNC);

	// Their data is read from this server's store: bring each in first.
	for (const index of [MAIN_PROFILE, ...others.map((p) => p.profile_index)]) {
		// biome-ignore lint/performance/noAwaitInLoops: one import at a time keeps the backend to one request in flight
		if (!(await sync.ensureImported(accountKey, index, nuvio))) {
			throw new Error(`Profile ${index} could not be imported`);
		}
	}

	for (const other of others) {
		const rows = store.liveRows(accountKey, other.profile_index);
		if (rows.length > 0) {
			store.applyWrites(accountKey, MAIN_PROFILE, rows);
		}
	}

	await mergeAddons(nuvio, others);
	await mergeCollections(nuvio, others);
	await forgetCollections(cache, accountKey, MAIN_PROFILE);

	for (const other of others) {
		// biome-ignore lint/performance/noAwaitInLoops: deletes in order; a failure stops before the profile list changes
		await nuvio.profiles.deleteData(other.profile_index);
		store.clearProfile(accountKey, other.profile_index);
		await forgetCollections(cache, accountKey, other.profile_index);
	}
	await nuvio.profiles.replace({
		p_client_max_profiles: MAX_PROFILES,
		p_profiles: [toProfileInput(main)],
	});
	await forgetProfiles(cache, accountKey);
	invalidateRegistry();
	logger.info("Merged profiles into the main one", {
		userId: accountKey,
		merged: others.map((profile) => profile.profile_index),
	});
	return nuvio.profiles.list();
}

/** The other profiles' own addons, after the main profile's, each URL once. */
async function mergeAddons(
	nuvio: NuvioClient,
	others: Profile[],
): Promise<void> {
	const pinned = pinnedAddons();
	const list = withoutPinned(await nuvio.addons.list(MAIN_PROFILE), pinned);
	const seen = new Set(list.map((addon) => addon.url));
	let added = false;
	for (const other of others) {
		if (other.uses_primary_addons) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: a handful of profiles, read in order
		const theirs = await nuvio.addons.list(other.profile_index);
		for (const addon of withoutPinned(theirs, pinned)) {
			if (!seen.has(addon.url)) {
				seen.add(addon.url);
				list.push(addon);
				added = true;
			}
		}
	}
	if (!added) {
		return;
	}
	await nuvio.addons.replace({
		p_profile_id: MAIN_PROFILE,
		p_addons: list.map((addon, index) => ({
			url: addon.url,
			name: addon.name ?? undefined,
			enabled: addon.enabled,
			sort_order: index,
		})),
	});
}

/** The other profiles' collections, after the main profile's, each id once. */
async function mergeCollections(
	nuvio: NuvioClient,
	others: Profile[],
): Promise<void> {
	const collectionsOf = async (index: number) =>
		normalizeCollections(
			(await nuvio.collections.pull(index))[0]?.collections_json,
		);
	const list = await collectionsOf(MAIN_PROFILE);
	const seen = new Set(list.map((collection) => collection.id));
	let added = false;
	for (const other of others) {
		for (const collection of await collectionsOf(other.profile_index)) {
			if (!seen.has(collection.id)) {
				seen.add(collection.id);
				list.push(collection);
				added = true;
			}
		}
	}
	if (added) {
		await nuvio.collections.replace({
			p_profile_id: MAIN_PROFILE,
			p_collections_json: list,
		});
	}
}

/** The account's name for its one profile: a username, or the part of an email before the @. */
export function defaultName(
	email: string | null | undefined,
	fallback?: string,
): string {
	const local = email?.split("@")[0]?.trim();
	const name = local || fallback?.trim() || "CINEVO";
	return name.slice(0, MAX_NAME);
}
