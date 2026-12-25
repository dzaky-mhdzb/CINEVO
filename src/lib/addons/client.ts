import { pooledMap } from "#lib/core/pool.js";
import { readJsonCapped, safeFetch } from "#lib/server/safe-fetch.js";
import type { Cache } from "#lib/services/cache.service.js";
import type { Logger } from "#lib/services/index.js";
import { addonCacheKey } from "./cache-key.ts";

// Cap on simultaneous upstream addon requests during a fan-out : keeps a
// many-addon profile from bursting well past a sane per-user request rate.
const FANOUT_CONCURRENCY = 6;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

/**
 * How long an addon answer is reused when the addon doesn't say (a
 * `Cache-Control: max-age` wins, capped at a day). Catalogs move the fastest:
 * a trending row, a Trakt watchlist. Streams are never kept: their links are
 * per user and expire.
 */
const CACHE_TTL_MS: Partial<Record<AddonResourceName, number>> = {
	catalog: 10 * 60_000,
	meta: 60 * 60_000,
	subtitles: 60 * 60_000,
	addon_catalog: 6 * 60 * 60_000,
};
const MAX_CACHE_TTL_MS = 24 * 60 * 60_000;

/** How long `response` may be reused, or 0 when it says not to. */
function cacheTtl(response: Response, fallbackMs: number): number {
	const header = response.headers.get("cache-control")?.toLowerCase() ?? "";
	if (/no-store|no-cache/.test(header)) {
		return 0;
	}
	const maxAge = /max-age=(\d+)/.exec(header)?.[1];
	return maxAge === undefined
		? fallbackMs
		: Math.min(Number(maxAge) * 1000, MAX_CACHE_TTL_MS);
}

/**
 * An aggregator such as AIOStreams answers a failure with a 200 and an entry
 * standing in for it (`[❌] AIOStreams - Error`, "Rate Limit Exceeded")
 * instead of an error status. Those stand-ins share this id prefix.
 */
const ERROR_ENTRY_PREFIX = "aiostreamserror.";
/** Tries of one request the addon turned away for its rate limit. */
const RATE_LIMIT_TRIES = 3;
/** The wait before trying again, when the addon names none; and the cap. */
const RATE_LIMIT_WAIT_MS = 2000;
const MAX_RATE_LIMIT_WAIT_MS = 5000;

const isErrorEntry = (entry: unknown): boolean =>
	typeof (entry as { id?: unknown } | null)?.id === "string" &&
	(entry as { id: string }).id.startsWith(ERROR_ENTRY_PREFIX);

/**
 * `data` without the error entries an aggregator mixes into a catalog, and
 * what the addon said went wrong when that was all it answered (a catalog of
 * nothing but error entries, or an error entry for a meta). Nothing it answers
 * that way is a title to show or an answer to keep.
 */
export function withoutErrorEntries(
	resource: AddonResourceName,
	data: unknown,
): { data: unknown; error: string | null } {
	const describe = (entry: unknown) => {
		const { description, name } = entry as {
			description?: unknown;
			name?: unknown;
		};
		return String(description ?? name ?? "error");
	};
	if (resource === "meta") {
		const meta = (data as { meta?: unknown } | null)?.meta;
		return isErrorEntry(meta)
			? { data, error: describe(meta) }
			: { data, error: null };
	}
	const metas = (data as { metas?: unknown } | null)?.metas;
	if (resource !== "catalog" || !Array.isArray(metas)) {
		return { data, error: null };
	}
	const kept = metas.filter((entry) => !isErrorEntry(entry));
	if (kept.length === metas.length) {
		return { data, error: null };
	}
	if (kept.length === 0) {
		return { data, error: describe(metas[0]) };
	}
	return { data: { ...(data as object), metas: kept }, error: null };
}

/** How long the addon asked to be left alone, within reason. */
function rateLimitWait(response: Response): number {
	const header =
		response.headers.get("ratelimit-reset") ??
		response.headers.get("retry-after");
	const seconds = Number(header);
	return header !== null && Number.isFinite(seconds) && seconds >= 0
		? Math.min(Math.max(seconds * 1000, 250), MAX_RATE_LIMIT_WAIT_MS)
		: RATE_LIMIT_WAIT_MS;
}

const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

import {
	type AddonRegistry,
	ANIME_DETAILS,
	type CatalogRef,
	type InstalledAddon,
	loadFailure,
} from "./registry.ts";
import type {
	AddonError,
	AddonResourceName,
	CatalogQuery,
	Meta,
	MetaPreview,
	MetaVideo,
	ResourceExtra,
	Stream,
	Subtitle,
} from "./types.ts";

export interface StreamWithSource extends Stream {
	addonId: string;
	addonName: string;
}

export interface SubtitleWithSource extends Subtitle {
	addonId: string;
	addonName: string;
}

/** One addon listed by an `addon_catalog` response : enough to preview + install it. */
export interface AddonCatalogEntry {
	transportUrl: string;
	manifest: {
		id: string;
		name: string;
		version?: string;
		description?: string;
		logo?: string;
		types: string[];
		resources: string[];
	};
}

/** Addon-supplied data : never trust the shape. Drops an entry missing what
 *  installing it needs (a URL) or showing it needs (an id + name). */
function normalizeAddonCatalogEntry(raw: unknown): AddonCatalogEntry | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}
	const entry = raw as { transportUrl?: unknown; manifest?: unknown };
	if (typeof entry.transportUrl !== "string" || !entry.transportUrl) {
		return null;
	}
	const manifest = entry.manifest as
		| {
				id?: unknown;
				name?: unknown;
				version?: unknown;
				description?: unknown;
				logo?: unknown;
				types?: unknown;
				resources?: unknown;
		  }
		| null
		| undefined;
	if (
		!manifest ||
		typeof manifest.id !== "string" ||
		typeof manifest.name !== "string"
	) {
		return null;
	}
	return {
		transportUrl: entry.transportUrl,
		manifest: {
			id: manifest.id,
			name: manifest.name,
			version:
				typeof manifest.version === "string" ? manifest.version : undefined,
			description:
				typeof manifest.description === "string"
					? manifest.description
					: undefined,
			logo: typeof manifest.logo === "string" ? manifest.logo : undefined,
			types: [
				...new Set(
					asArray<unknown>(manifest.types).filter(
						(type): type is string => typeof type === "string",
					),
				),
			],
			resources: [
				...new Set(
					asArray<unknown>(manifest.resources)
						.map((resource) =>
							typeof resource === "string"
								? resource
								: (resource as { name?: unknown } | null)?.name,
						)
						.filter((name): name is string => typeof name === "string"),
				),
			],
		},
	};
}

/** Addon resource request coordinates : everything but which addon serves it. */
interface ResourceRef {
	resource: AddonResourceName;
	type: string;
	id: string;
	extra?: ResourceExtra;
	/** Past whatever cache the addon or a CDN in front of it keeps. */
	fresh?: boolean;
}

function buildResourceUrl(baseUrl: string, ref: ResourceRef): string {
	const base = `${baseUrl}/${ref.resource}/${encodeURIComponent(ref.type)}/${encodeURIComponent(ref.id)}`;
	const segment = ref.extra
		? Object.entries(ref.extra)
				.filter(([, value]) => value !== undefined && value !== "")
				.map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
				.join("&")
		: "";
	return segment ? `${base}/${segment}.json` : `${base}.json`;
}

function asArray<T>(value: unknown): T[] {
	return Array.isArray(value) ? (value as T[]) : [];
}

/**
 * Keep the first entry per key. Addons repeat themselves (an episode listed
 * twice, the same trailer or cast name again, a title on two catalog pages),
 * and every list we render is a keyed `{#each}` : a repeat throws
 * `each_key_duplicate` and takes the page down.
 */
function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		const k = key(item);
		if (seen.has(k)) {
			return false;
		}
		seen.add(k);
		return true;
	});
}

/** Addons are inconsistent: `genres`/`cast`/`director` come as `string[]`, a comma string, or absent. */
function stringList(value: unknown): string[] {
	if (Array.isArray(value)) {
		return [
			...new Set(
				value.filter((entry): entry is string => typeof entry === "string"),
			),
		];
	}
	if (typeof value === "string" && value.trim()) {
		return [
			...new Set(
				value
					.split(",")
					.map((entry) => entry.trim())
					.filter(Boolean),
			),
		];
	}
	return [];
}

const KITSU_POSTER = /^https?:\/\/media\.kitsu\.(?:app|io)\//;
const IMDB_ID = /^tt\d+$/;

/**
 * Kitsu's posters are bare artwork, with no title or a Japanese one. An anime
 * with an IMDb id gets the poster Cinemeta's titles have, which names it.
 */
function titledPoster(raw: MetaPreview & { imdb_id?: unknown }) {
	if (typeof raw.poster !== "string" || !KITSU_POSTER.test(raw.poster)) {
		return raw.poster;
	}
	const imdb = [raw.id, raw.imdb_id].find(
		(id) => typeof id === "string" && IMDB_ID.test(id),
	);
	return imdb
		? `https://images.metahub.space/poster/medium/${imdb}/img`
		: raw.poster;
}

function normalizePreview(raw: MetaPreview): MetaPreview {
	return {
		...raw,
		poster: titledPoster(raw),
		genres: stringList(raw.genres),
	};
}

/** Cinemeta names the episode field `name`; the SDK spec calls it `title`. Accept both. */
function normalizeVideo(
	raw: MetaVideo & {
		name?: string;
		number?: number;
		description?: string;
		firstAired?: string;
		imdbRating?: string | number;
	},
): MetaVideo {
	const episode = raw.episode ?? raw.number;
	const rating =
		raw.rating ?? (raw.imdbRating != null ? String(raw.imdbRating) : undefined);
	return {
		...raw,
		title:
			raw.title ||
			raw.name ||
			(episode != null ? `Episode ${episode}` : "Episode"),
		episode,
		overview: raw.overview || raw.description,
		released: raw.released || raw.firstAired,
		rating: rating && rating !== "0" ? rating : undefined,
	};
}

/**
 * Pull people out of `meta.links` (Cinemeta's newer shape puts cast / crew
 * there : `{ name, category, url: "stremio:///search?search=..." }` : and leaves
 * the flat `cast` / `director` / `writer` fields empty).
 */
function peopleFromLinks(links: Meta["links"], category: string): string[] {
	const wanted = category.toLowerCase();
	return [
		...new Set(
			(links ?? [])
				.filter((link) => link.category?.toLowerCase() === wanted)
				.map((link) => link.name.trim())
				.filter(Boolean),
		),
	];
}

function normalizeMeta(raw: Meta): Meta {
	const links = raw.links;
	const cast = stringList(raw.cast);
	const director = stringList(raw.director);
	const writer = stringList(raw.writer);
	return {
		...raw,
		poster: titledPoster(raw),
		genres: stringList(raw.genres),
		cast: cast.length ? cast : peopleFromLinks(links, "Cast"),
		director: director.length ? director : peopleFromLinks(links, "Directors"),
		writer: writer.length ? writer : peopleFromLinks(links, "Writers"),
		videos: uniqueBy(
			asArray<
				MetaVideo & { name?: string; number?: number; description?: string }
			>(raw.videos).map(normalizeVideo),
			(video) => video.id,
		),
		trailerStreams: uniqueBy(
			asArray<{ title?: string; ytId?: unknown } | null>(
				raw.trailerStreams,
			).filter(
				(trailer): trailer is { title?: string; ytId: string } =>
					typeof trailer?.ytId === "string" && trailer.ytId !== "",
			),
			(trailer) => trailer.ytId,
		),
	};
}

/** Kitsu names a title in romanized Japanese or Chinese, its English name first among the aliases, which is how catalogs list it. */
function englishName(meta: Meta & { aliases?: unknown }): Meta {
	const [english] = stringList(meta.aliases);
	return english && /^[\p{Script=Latin}\p{Script=Common}]+$/u.test(english)
		? { ...meta, name: english }
		: meta;
}

/** `tt0213338`, `tmdb:123`, `kitsu:1` out of a title or episode id; null for anything else. */
function titleKey(id: unknown): string | null {
	if (typeof id !== "string") {
		return null;
	}
	const match = id.match(/^(tt\d+|(?:tmdb|kitsu):\d+)(?::|$)/);
	return match ? match[1] : null;
}

function idScheme(key: string): string {
	return key.startsWith("tt") ? "tt" : key.slice(0, key.indexOf(":"));
}

/**
 * True when the meta names a *different* title in the requested id's scheme
 * (an addon answering Cowboy Bebop 1998's `tt0213338` with the 2021 remake's
 * `tt1267295`). A meta with no comparable id doesn't contradict anything.
 */
function contradicts(meta: Meta, requestedId: string): boolean {
	const wanted = titleKey(requestedId);
	if (!wanted) {
		return false;
	}
	const scheme = idScheme(wanted);
	const keys = [meta.id, meta.imdb_id]
		.map(titleKey)
		.filter((key): key is string => key !== null && idScheme(key) === scheme);
	return keys.length > 0 && !keys.includes(wanted);
}

export interface AddonClientOptions {
	timeoutMs?: number;
	logger?: Pick<Logger, "warn">;
	/** Where addon answers are kept between requests; none, nothing is. */
	cache?: Cache;
	/** Waits out an addon's rate limit; tests pass one that doesn't. */
	wait?: (ms: number) => Promise<void>;
}

export class AddonClient {
	private readonly timeoutMs: number;
	private readonly logger?: Pick<Logger, "warn">;
	private readonly cache?: Cache;
	private readonly wait: (ms: number) => Promise<void>;

	constructor(
		private readonly registry: AddonRegistry,
		private readonly fetchImpl: typeof fetch,
		{
			timeoutMs = 15_000,
			logger,
			cache,
			wait = sleep,
		}: AddonClientOptions = {},
	) {
		this.timeoutMs = timeoutMs;
		this.logger = logger;
		this.cache = cache;
		this.wait = wait;
	}

	async getCatalog(
		query: CatalogQuery,
		addonId?: string,
	): Promise<{ metas: MetaPreview[]; from: CatalogRef } | null> {
		const ref = addonId
			? this.registry.findCatalog(addonId, query.type, query.id)
			: this.registry
					.catalogs()
					.find(
						(entry) =>
							entry.catalog.type === query.type &&
							entry.catalog.id === query.id,
					);
		if (!ref) {
			return null;
		}

		const extra: ResourceExtra = {};
		if (query.search) {
			extra.search = query.search;
		}
		if (query.genre) {
			extra.genre = query.genre;
		}
		if (query.skip) {
			extra.skip = query.skip;
		}

		const data = await this.request(ref.addon, {
			resource: "catalog",
			type: query.type,
			id: query.id,
			extra,
		});
		const anime = ref.catalog.type === "anime";
		return {
			metas: uniqueBy(
				asArray<MetaPreview>((data as { metas?: unknown } | null)?.metas).map(
					(raw) => {
						const meta = normalizePreview(raw);
						return anime ? { ...meta, anime } : meta;
					},
				),
				(meta) => `${meta.type}:${meta.id}`,
			),
			from: ref,
		};
	}

	async getMeta(
		type: string,
		id: string,
	): Promise<{ meta: Meta; addon: InstalledAddon } | null> {
		// Every provider starts at once, then they are awaited in registry order:
		// the answer is the highest-priority provider with a meta, and it lands
		// the moment that provider does, not when the slowest one gives up (up
		// to the 15 s timeout). A failure just hands priority to the next one,
		// and so does a meta for a different title than the one asked for; that
		// one is kept only as a last resort.
		const providers = this.registry.providersFor("meta", type, id);
		const pending = providers.map((addon) =>
			this.request(addon, { resource: "meta", type, id }).catch(() => null),
		);
		let fallback: { meta: Meta; addon: InstalledAddon } | null = null;
		for (const [index, response] of pending.entries()) {
			// biome-ignore lint/performance/noAwaitInLoops: the requests already run concurrently; awaiting in order is what makes priority win without waiting on the rest
			const meta = ((await response) as { meta?: Meta } | null)?.meta;
			if (!meta) {
				continue;
			}
			const addon = providers[index];
			if (!contradicts(meta, id)) {
				const known = normalizeMeta(meta);
				return {
					meta: addon === ANIME_DETAILS ? englishName(known) : known,
					addon,
				};
			}
			this.logger?.warn("Addon meta is for a different title, skipped", {
				addon: addon.manifest.id,
				requested: id,
				got: meta.imdb_id ?? meta.id,
			});
			fallback ??= { meta: normalizeMeta(meta), addon };
		}
		return fallback;
	}

	async getStreams(
		type: string,
		id: string,
		fresh = false,
	): Promise<{ streams: StreamWithSource[]; errors: AddonError[] }> {
		const { items, errors } = await this.fanOut(
			{ resource: "stream", type, id, fresh },
			(addon, data) =>
				asArray<Stream>((data as { streams?: unknown } | null)?.streams).map(
					(stream) => ({
						...stream,
						addonId: this.registry.idOf(addon),
						addonName: addon.manifest.name,
					}),
				),
		);
		return { streams: items, errors };
	}

	async getSubtitles(
		type: string,
		id: string,
		extra?: ResourceExtra,
	): Promise<{ subtitles: SubtitleWithSource[]; errors: AddonError[] }> {
		const { items, errors } = await this.fanOut(
			{ resource: "subtitles", type, id, extra },
			(addon, data) =>
				asArray<Subtitle>(
					(data as { subtitles?: unknown } | null)?.subtitles,
				).map((subtitle) => ({
					...subtitle,
					addonId: this.registry.idOf(addon),
					addonName: addon.manifest.name,
				})),
		);
		return { subtitles: items, errors };
	}

	/**
	 * One `addon_catalog` : an addon-hosted directory of *other* addons (a
	 * community repository, say). Unlike `getCatalog` / `fanOut`, this targets
	 * one specific addon's specific catalog; the caller already knows which
	 * one from `AddonRegistry.addonCatalogs()`.
	 */
	async getAddonCatalog(
		addonId: string,
		type: string,
		id: string,
	): Promise<{ addons: AddonCatalogEntry[] } | null> {
		const ref = this.registry.findAddonCatalog(addonId, type, id);
		if (!ref) {
			return null;
		}
		const data = await this.request(ref.addon, {
			resource: "addon_catalog",
			type,
			id,
		});
		return {
			addons: uniqueBy(
				asArray<unknown>((data as { addons?: unknown } | null)?.addons)
					.map(normalizeAddonCatalogEntry)
					.filter((entry): entry is AddonCatalogEntry => entry !== null),
				(entry) => entry.transportUrl,
			),
		};
	}

	private async fanOut<T>(
		ref: ResourceRef,
		map: (addon: InstalledAddon, data: unknown) => T[],
	): Promise<{ items: T[]; errors: AddonError[] }> {
		const providers = this.registry.providersFor(
			ref.resource,
			ref.type,
			ref.id,
		);
		const errors: AddonError[] = [];

		const batches = await pooledMap(
			providers,
			FANOUT_CONCURRENCY,
			async (addon) => {
				try {
					const data = await this.request(addon, ref);
					return map(addon, data);
				} catch (error) {
					this.logger?.warn("Addon request failed", {
						addon: addon.manifest.id,
						resource: ref.resource,
						error: String(error),
					});
					errors.push({
						addonUrl: addon.url,
						addonName: addon.manifest.name,
						resource: ref.resource,
						reason: loadFailure(error),
					});
					return [] as T[];
				}
			},
		);

		return { items: batches.flat(), errors };
	}

	/**
	 * Every answer but a stream list is kept in the cache, keyed by its URL.
	 * Stream lists carry per-user links that expire, so they always go to the
	 * addon (and only they can ask for `fresh`).
	 */
	private async request(
		addon: InstalledAddon,
		ref: ResourceRef,
	): Promise<unknown> {
		const url = new URL(buildResourceUrl(addon.baseUrl, ref));
		const ttl =
			ref.resource === "stream" ? undefined : CACHE_TTL_MS[ref.resource];
		const cache = ttl === undefined ? undefined : this.cache;
		const key = addonCacheKey(ref.resource, url.href);
		if (cache) {
			const cached = await cache.get(key);
			if (cached !== undefined) {
				return cached;
			}
		}
		const headers: Record<string, string> = { accept: "application/json" };
		// No addon protocol for it: the no-cache headers reach an addon or proxy
		// that honours them, the unique query string misses a CDN's cached copy.
		if (ref.fresh) {
			url.searchParams.set("nocache", String(Date.now()));
			headers["cache-control"] = "no-cache";
			headers.pragma = "no-cache";
		}
		const { response, data } = await this.fetchAnswer(url.href, ref, headers);
		const keepFor = cache ? cacheTtl(response, ttl ?? 0) : 0;
		if (cache && keepFor > 0) {
			await cache.set(key, data, keepFor);
		}
		return data;
	}

	/**
	 * One addon answer, with an aggregator's error entries taken out. A burst
	 * of rows over the addon's per-IP rate limit is asked again once the next
	 * window opens; any other error entry fails the request, so it is never
	 * cached and a later visit asks again.
	 */
	private async fetchAnswer(
		href: string,
		ref: ResourceRef,
		headers: Record<string, string>,
		attempt = 1,
	): Promise<{ response: Response; data: unknown }> {
		const response = await safeFetch(
			href,
			this.fetchImpl,
			{
				headers,
				signal: AbortSignal.timeout(this.timeoutMs),
			},
			{ allowHttp: true },
		);
		if (!response.ok) {
			throw new Error(`${ref.resource} request failed with ${response.status}`);
		}
		const { data, error } = withoutErrorEntries(
			ref.resource,
			await readJsonCapped(response, MAX_RESPONSE_BYTES),
		);
		if (error === null) {
			return { response, data };
		}
		if (/rate limit/i.test(error) && attempt < RATE_LIMIT_TRIES) {
			await this.wait(rateLimitWait(response));
			return this.fetchAnswer(href, ref, headers, attempt + 1);
		}
		throw new Error(`${ref.resource} request answered "${error}"`);
	}
}
