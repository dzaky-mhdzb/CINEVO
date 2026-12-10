import { Database } from "bun:sqlite";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { MemoryCache } from "#lib/services/cache.service.js";
import { CACHE, Container, LOGGER } from "#lib/services/index.js";
import type { LibraryRecord } from "#lib/sync/types.js";
import { UserDataEvents } from "./events.ts";
import { defaultName, ensureSingleProfile } from "./single-profile.ts";
import { UserDataStore } from "./store.ts";
import { NUVIO_SYNC, USER_DATA_STORE } from "./tokens.ts";
import type { StoredRow } from "./types.ts";

vi.mock("#lib/addons/server.js", () => ({ invalidateRegistry: vi.fn() }));
vi.mock("#lib/addons/pinned-config.js", () => ({
	pinnedAddons: () => ["https://pinned.example/manifest.json"],
}));

const U = "user-1";

function profile(index: number, over: Record<string, unknown> = {}) {
	return {
		id: `p${index}`,
		user_id: U,
		profile_index: index,
		name: `P${index}`,
		avatar_color_hex: "#000000",
		uses_primary_addons: false,
		avatar_id: null,
		avatar_url: null,
		pin_enabled: false,
		pin_locked_until: null,
		created_at: "",
		updated_at: "",
		...over,
	};
}

function film(id: string, at: number): StoredRow {
	const record: LibraryRecord = {
		contentId: id,
		contentType: "movie",
		name: id,
		poster: null,
		background: null,
		description: null,
		releaseInfo: null,
		imdbRating: null,
		genres: [],
		addedAt: at,
	};
	return { entity: "library", key: `movie:${id}`, record, deleted: false, at };
}

function addon(url: string) {
	return { url, name: null, enabled: true, sort_order: 0 };
}

let store: UserDataStore;
let sync: { ensureImported: ReturnType<typeof vi.fn> };
let ownsSession: boolean;
let nuvio: {
	profiles: Record<string, ReturnType<typeof vi.fn>>;
	addons: Record<string, ReturnType<typeof vi.fn>>;
	collections: Record<string, ReturnType<typeof vi.fn>>;
};
let locals: App.Locals;

beforeEach(() => {
	const db = new Database(":memory:");
	store = new UserDataStore({ connect: () => db }, new UserDataEvents());
	sync = { ensureImported: vi.fn(async () => true) };
	ownsSession = true;
	nuvio = {
		profiles: {
			list: vi.fn(async () => [profile(1)]),
			replace: vi.fn(async () => undefined),
			deleteData: vi.fn(async () => undefined),
		},
		addons: {
			list: vi.fn(async () => []),
			replace: vi.fn(async () => undefined),
		},
		collections: {
			pull: vi.fn(async () => []),
			replace: vi.fn(async () => undefined),
		},
	};
	const logger = { info: vi.fn(), warn: vi.fn(), debug: vi.fn() };
	const services = new Container("test")
		.provide(BUILT_IN_BACKEND, { ownsSession: () => ownsSession } as never)
		.provide(CACHE, new MemoryCache())
		.provide(LOGGER, { scoped: () => logger } as never)
		.provide(USER_DATA_STORE, store)
		.provide(NUVIO_SYNC, sync as never);
	locals = {
		session: {
			user: { id: U, email: "uji@cinevo.local" },
			accountKey: U,
			backend: null,
			trusted: true,
		},
		services,
	} as never;
});

const run = (profiles: ReturnType<typeof profile>[]) =>
	ensureSingleProfile(locals, nuvio as never, profiles as never);

describe("ensureSingleProfile", () => {
	it("leaves an account with just its main profile alone", async () => {
		await run([profile(1)]);
		expect(nuvio.profiles.replace).not.toHaveBeenCalled();
		expect(sync.ensureImported).not.toHaveBeenCalled();
	});

	it("gives a fresh account its main profile, named after it", async () => {
		await run([]);
		expect(nuvio.profiles.replace).toHaveBeenCalledWith({
			p_client_max_profiles: 6,
			p_profiles: [expect.objectContaining({ profile_index: 1, name: "uji" })],
		});
	});

	it("folds the other profiles' data into the main one, newer copy winning, then deletes them", async () => {
		store.applyWrites(U, 1, [film("a", 100), film("only-main", 100)]);
		store.applyWrites(U, 2, [film("a", 200), film("only-second", 100)]);
		store.applyWrites(U, 3, [film("only-third", 100)]);

		await run([profile(1), profile(2), profile(3)]);

		const main = store.liveRows(U, 1);
		expect(main.map((row) => row.key).sort()).toEqual([
			"movie:a",
			"movie:only-main",
			"movie:only-second",
			"movie:only-third",
		]);
		expect(main.find((row) => row.key === "movie:a")?.at).toBe(200);
		expect(store.liveRows(U, 2)).toEqual([]);
		expect(store.liveRows(U, 3)).toEqual([]);
		expect(nuvio.profiles.deleteData.mock.calls).toEqual([[2], [3]]);
		expect(nuvio.profiles.replace).toHaveBeenLastCalledWith({
			p_client_max_profiles: 6,
			p_profiles: [expect.objectContaining({ profile_index: 1, name: "P1" })],
		});
	});

	it("adds the other profiles' own addons after the main one's, once each, never the pinned one", async () => {
		nuvio.addons.list.mockImplementation(async (index: number) =>
			index === 1
				? [addon("https://pinned.example/manifest.json"), addon("https://a/m")]
				: index === 2
					? [addon("https://a/m"), addon("https://b/m")]
					: [addon("https://shared/m")],
		);

		await run([
			profile(1),
			profile(2),
			profile(3, { uses_primary_addons: true }),
		]);

		expect(nuvio.addons.replace).toHaveBeenCalledWith({
			p_profile_id: 1,
			p_addons: [
				expect.objectContaining({ url: "https://a/m", sort_order: 0 }),
				expect.objectContaining({ url: "https://b/m", sort_order: 1 }),
			],
		});
	});

	it("adds the other profiles' collections by id", async () => {
		const collection = (id: string) => ({ id, title: id, folders: [] });
		nuvio.collections.pull.mockImplementation(async (index: number) => [
			{
				collections_json:
					index === 1 ? [collection("x")] : [collection("x"), collection("y")],
			},
		]);

		await run([profile(1), profile(2)]);

		expect(nuvio.collections.replace).toHaveBeenCalledWith({
			p_profile_id: 1,
			p_collections_json: [
				expect.objectContaining({ id: "x" }),
				expect.objectContaining({ id: "y" }),
			],
		});
	});

	it("deletes nothing when a profile can't be imported", async () => {
		sync.ensureImported.mockImplementation(
			async (_user: string, index: number) => index !== 2,
		);
		await expect(run([profile(1), profile(2)])).rejects.toThrow();
		expect(nuvio.profiles.deleteData).not.toHaveBeenCalled();
		expect(nuvio.profiles.replace).not.toHaveBeenCalled();
	});

	it("never merges or deletes another backend's profiles", async () => {
		ownsSession = false;
		await run([profile(1), profile(2)]);
		expect(nuvio.profiles.deleteData).not.toHaveBeenCalled();
		expect(nuvio.profiles.replace).not.toHaveBeenCalled();
	});

	it("runs one merge per account when two loads ask at once", async () => {
		const profiles = [profile(1), profile(2)];
		await Promise.all([run(profiles), run(profiles)]);
		expect(nuvio.profiles.deleteData).toHaveBeenCalledTimes(1);
	});
});

describe("defaultName", () => {
	it("is the username or the part of an email before the @, at most 30 characters", () => {
		expect(defaultName("uji@cinevo.local")).toBe("uji");
		expect(defaultName(`${"x".repeat(40)}@example.com`)).toHaveLength(30);
		expect(defaultName(null, "Living room")).toBe("Living room");
		expect(defaultName(undefined)).toBe("CINEVO");
	});
});
