<script lang="ts">
	import {
		BookmarkCheckIcon,
		BookmarkIcon,
		BookmarkOffIcon,
	} from "@lucide/svelte";
	import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
	import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
	import InfoIcon from "@lucide/svelte/icons/info";
	import PlayIcon from "@lucide/svelte/icons/play";
	import SparklesIcon from "@lucide/svelte/icons/sparkles";
	import { cubicOut } from "svelte/easing";
	import { toast } from "svelte-sonner";
	import type { HomeRow } from "#lib/addons/catalog-queries.js";
	import type { MetaPreview } from "#lib/addons/index.js";
	import QueryError from "#lib/components/feedback/query-error.svelte";
	import ScrollRail from "#lib/components/layout/scroll-rail.svelte";
	import ContinueWatchingCard from "#lib/components/media/continue-watching-card.svelte";
	import MediaHero, {
		heroIcon,
		heroPrimary,
		heroSecondary,
	} from "#lib/components/media/hero.svelte";
	import MediaRow from "#lib/components/media/row.svelte";
	import { Button } from "#lib/components/ui/button/index.js";
	import { backdropSrcset } from "#lib/core/images.js";
	import { prefersReducedMotion } from "#lib/core/motion.js";
	import { streamed } from "#lib/core/stream.svelte.js";
	import {
		type CachedHome,
		readHomeCache,
		writeHomeCache,
	} from "#lib/home/home-cache.js";
	import { m } from "#lib/i18n/index.js";
	import { catalogTitles } from "#lib/settings/home-layout.js";
	import { sync } from "#lib/sync/store.svelte.js";
	import { syncOwner } from "#lib/sync/types.js";
	import { cn } from "#lib/utils.js";
	import {
		CONTINUE_WATCHING_LIMIT,
		resumeName,
	} from "#lib/watch/continue-watching.js";
	import type { ResumeRow } from "#lib/watch/watch-data.js";
	import { browser } from "$app/env";
	import { invalidateAll } from "$app/navigation";
	import { resolve } from "$app/paths";

	let { data } = $props();

	// `data.*` can be briefly undefined during a `forkPreloads` speculative
	// render : read every field defensively.
	const profileName = $derived(data.profile?.name ?? "");

	// `data.library` / `data.resume` stream in from the server load (unawaited
	// promises) so the shell paints instantly. The sync store takes over as the
	// live source the moment it's authoritative, so a brief empty value is fine.
	const libraryStream = streamed(() => data.library, []);
	const resumeStream = streamed(() => data.resume, []);
	const ssrLibrary = $derived(libraryStream.current);

	// The last home this device showed, painted right after mount (never during
	// hydration : the server rendered skeletons) and replaced as fresh data lands.
	const owner = $derived(
		data.accountKey && data.profile
			? syncOwner(data.accountKey, data.profile.profile_index)
			: null,
	);
	let cached = $state<CachedHome | null>(null);
	$effect(() => {
		cached = owner ? readHomeCache(owner) : null;
	});

	const ssrResume = $derived(
		resumeStream.ready ? resumeStream.current : (cached?.resume ?? []),
	);

	// Titles the viewer removed from the row this session. `sync.clearProgress`
	// drops the underlying API row, but the SSR / store snapshot still carries it
	// until the next pull : filter those out here.
	let dismissed = $state(new Set<string>());
	function dismiss(id: string) {
		dismissed = new Set(dismissed).add(id);
	}

	// Continue-watching. The load ships rows already joined to addon meta (name
	// / art, with a finished series episode rolled forward to the next one);
	// the local store is the live source once authoritative. Meta falls back to
	// the library mirror, then to the card's own fallback art.
	const enrichedById = $derived(
		new Map(ssrResume.map((item) => [item.id, item])),
	);

	interface ResumeBase {
		id: string;
		type: "movie" | "series";
		videoId: string;
		season: number | null;
		episode: number | null;
		progress: number;
		remainingMs: number;
		lastWatched: number;
	}

	// The in-progress rows before enrichment: the local store when it's
	// authoritative, otherwise the SSR payload (ordered, so `-index` keeps order).
	function baseResumeRows(): Map<string, ResumeBase> {
		const base = new Map<string, ResumeBase>();
		if (sync.authoritative) {
			for (const row of sync.progress) {
				if (row.duration <= 60_000 || row.position >= row.duration * 0.9) {
					continue;
				}
				const existing = base.get(row.contentId);
				if (existing && existing.lastWatched >= row.lastWatched) {
					continue;
				}
				base.set(row.contentId, {
					id: row.contentId,
					type: row.contentType,
					videoId: row.videoId,
					season: row.season,
					episode: row.episode,
					progress: row.position / row.duration,
					remainingMs: Math.max(0, row.duration - row.position),
					lastWatched: row.lastWatched,
				});
			}
			return base;
		}
		for (const [index, row] of (ssrResume ?? []).entries()) {
			base.set(row.id, {
				id: row.id,
				type: row.type,
				videoId: row.videoId,
				season: row.season,
				episode: row.episode,
				progress: row.progress,
				remainingMs: row.remainingMs,
				lastWatched: -index,
			});
		}
		return base;
	}

	// Merge a base row with the enriched-query hit, the library mirror and (for
	// the name) the history mirror, in that order of preference, down to the
	// card's own fallback art.
	function resumeCard(entry: ResumeBase): ResumeRow {
		const rich = enrichedById.get(entry.id);
		const lib = sync.library.find((record) => record.contentId === entry.id);
		const seen = sync.history.find(
			(record) =>
				record.contentId === entry.id && record.title !== record.contentId,
		);
		return {
			id: entry.id,
			type: entry.type,
			name: resumeName(entry.id, rich?.name, lib?.name, seen?.title),
			poster: rich?.poster ?? lib?.poster ?? null,
			background: rich?.background ?? lib?.background ?? lib?.poster ?? null,
			logo: rich?.logo ?? null,
			videoId: rich?.videoId ?? entry.videoId,
			season: rich?.season ?? entry.season,
			episode: rich?.episode ?? entry.episode,
			episodeTitle: rich?.episodeTitle ?? null,
			progress: rich?.progress ?? entry.progress,
			remainingMs: rich?.remainingMs ?? entry.remainingMs,
		};
	}

	const resume = $derived.by<ResumeRow[]>(() => {
		const cards = new Map<string, ResumeRow>();

		for (const entry of [...baseResumeRows().values()].sort(
			(a, b) => b.lastWatched - a.lastWatched,
		)) {
			if (!dismissed.has(entry.id)) {
				cards.set(entry.id, resumeCard(entry));
			}
		}

		// A finished series that rolled forward to its next episode: `progress` is
		// now 0 so it isn't "in progress" locally : the load's resolved rows are
		// its only source.
		for (const item of ssrResume) {
			if (!(cards.has(item.id) || dismissed.has(item.id))) {
				cards.set(item.id, item);
			}
		}

		return [...cards.values()]
			.filter((item) => item.progress < 0.9)
			.slice(0, CONTINUE_WATCHING_LIMIT);
	});

	// The "My library" row reads the local store once it's authoritative so an
	// add/remove (incl. a right-click action on any poster) reflects instantly —
	// unless the store is authoritative-but-empty over a non-empty SSR payload.
	const library = $derived(
		sync.authoritative &&
			(sync.library.length > 0 || (ssrLibrary ?? []).length === 0)
			? sync.library.map((record) => ({
					id: record.contentId,
					type: record.contentType,
					name: record.name,
					poster: record.poster ?? undefined,
					releaseInfo: record.releaseInfo ?? undefined,
					imdbRating: record.imdbRating ?? undefined,
				}))
			: (ssrLibrary ?? []),
	);

	// Catalog rows are fetched by the load and streamed down with the page: the
	// headers first, then each row's titles as its own addon answers. Until the
	// headers land, the cached feed stands in; a row still out shows its cached
	// titles, else a skeleton. `fresh` is keyed by row and filled as each settles.
	const rowsStream = streamed(
		() => data.rows,
		null as Awaited<typeof data.rows>,
	);
	const rowsLoading = $derived(!(rowsStream.ready || cached));
	const rowsFailed = $derived(rowsStream.ready && rowsStream.current === null);

	type RowHeader = Omit<HomeRow, "metas">;
	const rowKey = (row: RowHeader) => `${row.addonId}|${row.type}|${row.id}`;
	let fresh = $state<Record<string, MetaPreview[]>>({});
	$effect(() => {
		for (const slot of rowsStream.current ?? []) {
			void slot.metas.then((metas) => {
				fresh[rowKey(slot)] = metas;
			});
		}
	});

	const headers = $derived<RowHeader[]>(
		rowsStream.ready ? (rowsStream.current ?? []) : (cached?.rows ?? []),
	);
	const cachedMetas = $derived(
		new Map((cached?.rows ?? []).map((row) => [rowKey(row), row.metas])),
	);
	// `metas` undefined: still out, with nothing cached for it.
	const rows = $derived(
		headers.map((header) => ({
			...header,
			metas: fresh[rowKey(header)] ?? cachedMetas.get(rowKey(header)),
		})),
	);
	const rowsEmpty = $derived(
		rowsStream.ready &&
			headers.every((header) => fresh[rowKey(header)]?.length === 0),
	);

	// Once every row has settled, keep this feed for the next visit.
	$effect(() => {
		const slots = rowsStream.current;
		const resumeRows = resumeStream.ready ? resumeStream.current : null;
		const key = owner;
		if (!(key && slots && resumeRows)) {
			return;
		}
		void Promise.all(
			slots.map(async ({ addonId, addonName, type, id, title, metas }) => ({
				addonId,
				addonName,
				type,
				id,
				title,
				metas: await metas,
			})),
		).then((settled) =>
			writeHomeCache(key, {
				rows: settled.filter((row) => row.metas.length > 0),
				resume: resumeRows,
			}),
		);
	});

	// Spotlight carousel: picked once, from whichever of the top rows land first
	// (cached ones included), so the shuffle stays stable across re-renders.
	let spotlights = $state<MetaPreview[]>([]);
	const heroPending = $derived(
		rowsLoading ||
			(spotlights.length === 0 &&
				rows.slice(0, 4).some((row) => row.metas === undefined)),
	);
	$effect(() => {
		if (spotlights.length > 0) {
			return;
		}
		const seen = new Set<string>();
		const candidates = rows
			.slice(0, 4)
			.flatMap((row) => row.metas ?? [])
			.filter((meta) => {
				if (!meta.background || seen.has(meta.id)) {
					return false;
				}
				seen.add(meta.id);
				return true;
			});
		// Writing `[]` here would re-trigger this effect (it reads `spotlights`).
		if (candidates.length === 0) {
			return;
		}
		for (let i = candidates.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[candidates[i], candidates[j]] = [candidates[j], candidates[i]];
		}
		spotlights = candidates.slice(0, 6);
	});

	// Auto-advancing featured carousel. The clock is the active dot itself: its
	// playhead fills over `HERO_DWELL` and the slide steps when the fill's
	// animation ends, so pausing the animation (hover, keyboard focus) pauses the
	// carousel with it and the two can't drift apart. Under reduced motion the
	// fill doesn't animate, so nothing auto-advances.
	let heroIndex = $state(0);
	let heroPaused = $state(false);
	const HERO_DWELL = 8000;
	const HERO_FADE = 700;
	const HERO_PAGE = 420;

	// How the next step moves. A swipe or an arrow pages sideways, the slides
	// side by side like a pager, starting from wherever the finger let go
	// (`from`, px). The playhead and the dots crossfade in place.
	interface HeroPage {
		dir: 1 | -1;
		from: number;
	}
	let heroPage = $state<HeroPage | null>(null);

	function goToHero(index: number) {
		const count = spotlights.length;
		if (count === 0) {
			return;
		}
		heroPage = null;
		heroIndex = ((index % count) + count) % count;
	}

	function stepHero(direction: 1 | -1, page: HeroPage | null = null) {
		const count = spotlights.length;
		heroPage = page;
		heroIndex = (heroIndex + direction + count) % count;
	}

	function heroIn(_node: Element, { page }: { page: HeroPage | null }) {
		if (prefersReducedMotion()) {
			return { duration: 0 };
		}
		if (page) {
			// Enters from the side the finger pulled it in from, already as far in
			// as the drag had got.
			const start = page.dir * window.innerWidth + page.from;
			return {
				duration: HERO_PAGE,
				easing: cubicOut,
				css: (t: number) =>
					`transform: translate3d(${start * (1 - t)}px, 0, 0)`,
			};
		}
		return {
			duration: HERO_FADE,
			easing: cubicOut,
			css: (t: number) => `opacity: ${t}`,
		};
	}

	// On a crossfade the outgoing slide's backdrop stays as it is under the
	// incoming one, so the page never shows through, but its copy and dots go
	// at once (`data-leaving`, see `media/hero.svelte`): two titles and two
	// descriptions half-faded over each other read as a glitch. On a page it
	// slides off whole. `inert` keeps taps and screen readers off it either way.
	function heroOut(node: Element, { page }: { page: HeroPage | null }) {
		if (node instanceof HTMLElement) {
			node.inert = true;
		}
		if (prefersReducedMotion()) {
			return { duration: 0 };
		}
		if (page) {
			const end = -page.dir * window.innerWidth;
			return {
				duration: HERO_PAGE,
				easing: cubicOut,
				css: (_t: number, u: number) =>
					`transform: translate3d(${page.from + (end - page.from) * u}px, 0, 0)`,
			};
		}
		node.setAttribute("data-leaving", "");
		return { duration: HERO_FADE };
	}

	// Fetch the backdrops on either side ahead of time (same srcset as the
	// hero's `<img>`): a swipe goes back as often as forward, and a slide whose
	// backdrop is still downloading fades in over a black frame.
	$effect(() => {
		const count = spotlights.length;
		if (!browser || count < 2) {
			return;
		}
		for (const step of [1, -1]) {
			const url = spotlights[(heroIndex + step + count) % count]?.background;
			if (!url) {
				continue;
			}
			const img = new Image();
			const bd = backdropSrcset(url);
			if (bd) {
				img.sizes = bd.sizes;
				img.srcset = bd.srcset;
			}
			img.src = url;
		}
	});

	$effect(() => {
		if (heroIndex >= spotlights.length) {
			heroIndex = 0;
		}
	});

	// Only a real hover or keyboard focus pauses. A tap on a phone also fires
	// `mouseenter` and focuses the button it lands on, and neither is undone
	// until the next tap elsewhere, so the carousel stopped for good.
	function onHeroPointerEnter(event: PointerEvent) {
		if (event.pointerType === "mouse") {
			heroPaused = true;
		}
	}

	function onHeroPointerLeave(event: PointerEvent) {
		if (event.pointerType === "mouse") {
			heroPaused = false;
		}
	}

	function onHeroFocusIn(event: FocusEvent) {
		if (
			event.target instanceof Element &&
			event.target.matches(":focus-visible")
		) {
			heroPaused = true;
		}
	}

	// Touch swipe : the arrow buttons are desktop-only (`hidden sm:flex`), so a
	// touch viewer's only way to step the carousel is otherwise the dots. The
	// slide follows the finger once the drag is plainly sideways (the first
	// 8px decide; `touch-pan-y` leaves vertical drags to the page scroll), and
	// either pages on from there or springs back.
	let swipeStartX = 0;
	let swipeStartY = 0;
	let tracking = false;
	let swipeAxis: "x" | "y" | null = null;
	let dragX = $state(0);
	let dragging = $state(false);
	const SWIPE_THRESHOLD = 40;

	function onHeroPointerDown(event: PointerEvent) {
		if (event.pointerType !== "touch" || spotlights.length < 2) {
			return;
		}
		tracking = true;
		swipeAxis = null;
		swipeStartX = event.clientX;
		swipeStartY = event.clientY;
	}

	function onHeroPointerMove(event: PointerEvent) {
		if (!tracking) {
			return;
		}
		const dx = event.clientX - swipeStartX;
		const dy = event.clientY - swipeStartY;
		if (swipeAxis === null) {
			if (Math.abs(dx) < 8 && Math.abs(dy) < 8) {
				return;
			}
			swipeAxis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
		}
		if (swipeAxis !== "x") {
			tracking = false;
			return;
		}
		dragging = true;
		dragX = dx;
	}

	// The slide the drag is pulling in, peeking beside the dragged one: its
	// backdrop under the hero's scrims, exactly where `heroIn` will start it.
	const heroPeek = $derived.by(() => {
		const count = spotlights.length;
		if (!dragging || dragX === 0 || count < 2) {
			return null;
		}
		const dir = dragX < 0 ? 1 : -1;
		const background =
			spotlights[(heroIndex + dir + count) % count]?.background;
		return background
			? { background, x: dragX + dir * window.innerWidth }
			: null;
	});

	function endHeroSwipe(commit: boolean) {
		const dx = dragX;
		tracking = false;
		dragging = false;
		dragX = 0;
		if (commit && Math.abs(dx) >= SWIPE_THRESHOLD) {
			const dir = dx < 0 ? 1 : -1;
			stepHero(dir, { dir, from: dx });
		}
	}

	const spotlight = $derived(spotlights[heroIndex] ?? null);

	const spotlightHref = $derived(
		spotlight
			? resolve(
					`detail/${encodeURIComponent(spotlight.type)}/${encodeURIComponent(spotlight.id)}`,
				)
			: "",
	);

	const spotlightRating = $derived(
		spotlight
			? typeof spotlight.imdbRating === "number"
				? spotlight.imdbRating.toFixed(1)
				: spotlight.imdbRating || null
			: null,
	);

	const spotlightType = $derived(
		spotlight?.type === "series" ? "series" : "movie",
	);
	const spotlightInLibrary = $derived(
		Boolean(
			spotlight &&
				sync.authoritative &&
				sync.isInLibrary(spotlightType, spotlight.id),
		),
	);

	function toggleSpotlightLibrary() {
		if (!spotlight) {
			return;
		}
		const removing = spotlightInLibrary;
		sync.toggleLibrary({
			contentId: spotlight.id,
			contentType: spotlightType,
			remove: removing,
			name: spotlight.name,
			poster: spotlight.poster ?? null,
			background: spotlight.background ?? null,
			description: spotlight.description ?? null,
			releaseInfo: spotlight.releaseInfo ?? null,
			imdbRating:
				typeof spotlight.imdbRating === "number"
					? spotlight.imdbRating
					: Number(spotlight.imdbRating) || null,
			genres: spotlight.genres,
		});
		toast.success(
			removing
				? m.library_removed_title({ title: spotlight.name })
				: m.library_added_title({ title: spotlight.name }),
		);
	}

	// Cinemeta exposes the same catalog id ("top" → "Popular") for both movie and
	// series, so titles collide: `catalogTitles` suffixes the repeats.
	const rowTitles = $derived(catalogTitles(headers));
</script>

<div class="flex flex-col gap-12">
  <!-- Stable page heading : the hero title rotates, so a screen reader must not
	     hear a changing movie name as the `h1`. -->
  <h1 class="sr-only">{m.nav_home()}</h1>
  {#if spotlight}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      role="group"
      aria-roledescription={m.home_carousel()}
      aria-label={m.home_featured_titles()}
      onpointerenter={onHeroPointerEnter}
      onpointerleave={onHeroPointerLeave}
      onfocusin={onHeroFocusIn}
      onfocusout={() => (heroPaused = false)}
      onpointerdown={onHeroPointerDown}
      onpointermove={onHeroPointerMove}
      onpointerup={() => endHeroSwipe(true)}
      onpointercancel={() => endHeroSwipe(false)}
      class="grid touch-pan-y *:col-start-1 *:row-start-1"
    >
      {#if heroPeek}
        {@const bd = backdropSrcset(heroPeek.background)}
        <div
          aria-hidden="true"
          class="dark pointer-events-none relative mx-[calc(50%-50vw)] -mt-(--shell-top) overflow-hidden bg-background"
          style:transform={`translate3d(${heroPeek.x}px, 0, 0)`}
        >
          <img
            src={heroPeek.background}
            srcset={bd?.srcset}
            sizes={bd?.sizes}
            alt=""
            class="absolute inset-0 size-full object-cover object-top"
          />
          <div
            class="absolute inset-0 bg-linear-to-t from-background from-15% via-background/45 via-55% to-transparent to-90%"
          ></div>
          <div
            class="absolute inset-0 bg-linear-to-r from-background/90 via-background/40 to-transparent"
          ></div>
        </div>
      {/if}
      {#key spotlight.id}
        <div
          in:heroIn={{ page: heroPage }}
          out:heroOut={{ page: heroPage }}
          style:transform={dragX ? `translate3d(${dragX}px, 0, 0)` : undefined}
          style:transition={dragging
            ? "none"
            : "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)"}
        >
          <MediaHero
            title={spotlight.name}
            headingLevel={2}
            logo={spotlight.logo}
            background={spotlight.background}
            poster={spotlight.poster}
            eyebrow={m.home_featured()}
            description={spotlight.description}
            rating={spotlightRating}
            year={spotlight.releaseInfo}
            genres={spotlight.genres ?? []}
          >
            {#snippet actions()}
              <Button size="lg" class={heroPrimary} href={spotlightHref}>
                <PlayIcon data-icon="inline-start" class="fill-current" /> {m.home_watch_now()}
              </Button>
              <Button size="lg" variant="outline" class={heroSecondary} href={spotlightHref}>
                <InfoIcon data-icon="inline-start" />
                {m.home_more_info()}
              </Button>
              <Button
                size="lg"
                class={`group ${heroIcon}`}
                title={spotlightInLibrary ? m.home_remove_from_library() : m.library_add()}
                variant="outline"
                onclick={toggleSpotlightLibrary}
              >
                {#if spotlightInLibrary}
                  <BookmarkIcon
                    data-icon="inline-start"
                    class="block group-hover:hidden"
                  />
                  <BookmarkOffIcon
                    class="hidden group-hover:block"
                    data-icon="inline-start"
                  />
                  <span class="sr-only">{m.home_remove_from_library()}</span>
                {:else}
                  <BookmarkIcon
                    class="block group-hover:hidden"
                    data-icon="inline-start"
                  />
                  <BookmarkCheckIcon
                    class="hidden group-hover:block"
                    data-icon="inline-start"
                  />
                  <span class="sr-only">{m.library_add()}</span>
                {/if}
              </Button>
            {/snippet}

            {#snippet overlay()}
              {#if spotlights.length > 1}
                <div
                  class="absolute right-6 bottom-6 flex items-center gap-3 transition-opacity duration-150 in-data-leaving:opacity-0"
                >
                  <div class="flex gap-1.5">
                    {#each spotlights as item, index (item.id)}
                      <button
                        type="button"
                        aria-label={m.home_show_title({ title: item.name })}
                        aria-current={index === heroIndex ? "true" : undefined}
                        onclick={() => goToHero(index)}
                        class={cn(
                          "relative h-1.5 overflow-hidden rounded-full transition-[width,background-color] duration-300",
                          index === heroIndex
                            ? "w-8 bg-foreground/25"
                            : "w-1.5 bg-foreground/30 hover:bg-foreground/50",
                        )}
                      >
                        {#if index === heroIndex}
                          <!-- The playhead: fills while this slide is up. Only
                               the live slide's fill steps the carousel; the
                               one fading out under it may still be running. -->
                          <span
                            class="animate-playhead absolute inset-0 rounded-full bg-primary"
                            style:--playhead-duration={`${HERO_DWELL}ms`}
                            style:animation-play-state={heroPaused || dragging
                              ? "paused"
                              : "running"}
                            onanimationend={() => {
                              if (index === heroIndex) {
                                stepHero(1);
                              }
                            }}
                          ></span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                  <div class="hidden gap-1 sm:flex">
                    <button
                      type="button"
                      aria-label={m.home_previous_featured()}
                      onclick={() => stepHero(-1, { dir: -1, from: 0 })}
                      class="flex size-8 items-center justify-center rounded-full glass transition hover:bg-background"
                    >
                      <ChevronLeftIcon class="size-4" />
                    </button>
                    <button
                      type="button"
                      aria-label={m.home_next_featured()}
                      onclick={() => stepHero(1, { dir: 1, from: 0 })}
                      class="flex size-8 items-center justify-center rounded-full glass transition hover:bg-background"
                    >
                      <ChevronRightIcon class="size-4" />
                    </button>
                  </div>
                </div>
              {/if}
            {/snippet}
          </MediaHero>
        </div>
      {/key}
    </div>
  {:else if heroPending}
    <!-- Same box as `media-hero.svelte` so the row below doesn't jump when
		     the real hero paints. -->
    <section
      class="relative isolate mx-[calc(50%-50vw)] -mt-(--shell-top) mb-2 overflow-hidden"
      aria-hidden="true"
    >
      <div
        class="absolute inset-0 -z-10 bg-linear-to-br from-muted/60 to-background"
      ></div>
      <div
        data-tv-gutter
        class="mx-auto flex items-end gap-8 px-6 pt-32 pb-12 max-md:min-h-[88svh] lg:min-h-[72vh] lg:pb-14"
      >
        <div class="hidden w-52 shrink-0 lg:block">
          <div class="skeleton aspect-2/3 w-full rounded-2xl"></div>
        </div>
        <div class="flex w-full max-w-2xl flex-col gap-4">
          <div class="skeleton h-4 w-24 rounded"></div>
          <div class="skeleton h-12 w-2/3 rounded-lg lg:h-16"></div>
          <div class="skeleton h-4 w-40 rounded"></div>
          <div class="skeleton h-16 w-full max-w-xl rounded-lg"></div>
          <div class="mt-2 flex gap-3">
            <div class="skeleton h-11 w-32 rounded-md"></div>
            <div class="skeleton h-11 w-36 rounded-md"></div>
          </div>
        </div>
      </div>
    </section>
  {:else}
    <h2 class="text-3xl font-medium tracking-tight">
      {m.home_welcome_back({ name: profileName })}
    </h2>
  {/if}

  <div class="relative flex flex-col gap-10 sm:gap-12">

    {#if resume.length > 0}
      <section class="flex flex-col gap-3">
        <h2 class="text-xl font-semibold tracking-tight">{m.home_continue_watching()}</h2>
        <ScrollRail label={m.home_continue_watching()} trackClass="gap-4 pt-1 pb-2">
          {#each resume as item (`${item.type}:${item.videoId}`)}
            <ContinueWatchingCard {item} onClear={dismiss} />
          {/each}
        </ScrollRail>
      </section>
    {/if}

    {#if library.length > 0}
      <MediaRow title={m.home_my_library()} items={library} href={resolve("library")} />
    {/if}

    {#if rowsFailed}
      <QueryError
        message={m.home_rows_failed()}
        onRetry={() => invalidateAll()}
      />
    {:else if rowsLoading}
      {#each { length: 4 } as _row, index (index)}
        <section class="flex flex-col gap-3">
          <div class="skeleton h-6 w-40 rounded"></div>
          <div class="no-scrollbar -mx-2 max-sm:-mx-6 flex gap-4 overflow-hidden px-2 max-sm:px-6 py-1">
            {#each { length: 8 } as _tile, tile (tile)}
              <div class="flex w-40 shrink-0 flex-col gap-2.5 sm:w-44">
                <div class="skeleton aspect-2/3 rounded-xl"></div>
                <div class="skeleton h-3.5 w-3/4 rounded"></div>
                <div class="skeleton h-3 w-2/5 rounded"></div>
              </div>
            {/each}
          </div>
        </section>
      {/each}
    {:else if rowsEmpty}
      <div class="py-6">
        <div
          class="mx-auto max-w-md rounded-2xl border border-border/60 bg-linear-to-b from-muted/40 to-transparent px-6 py-14 text-center"
        >
          <span
            class="mx-auto flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground ring-1 ring-border"
          >
            <SparklesIcon class="size-7" />
          </span>
          <p class="mt-4 text-lg font-semibold tracking-tight">
            {m.home_empty_title()}
          </p>
          <p class="mt-1 text-sm text-muted-foreground">
            {m.home_empty_description()}
          </p>
        </div>
      </div>
    {:else}
      {#each rows as row, index (rowKey(row))}
        {#if row.metas === undefined}
          <section class="flex flex-col gap-3">
            <h2 class="text-xl font-semibold tracking-tight">{rowTitles[index]}</h2>
            <div class="no-scrollbar -mx-2 max-sm:-mx-6 flex gap-4 overflow-hidden px-2 max-sm:px-6 py-1">
              {#each { length: 8 } as _tile, tile (tile)}
                <div class="flex w-40 shrink-0 flex-col gap-2.5 sm:w-44">
                  <div class="skeleton aspect-2/3 rounded-xl"></div>
                  <div class="skeleton h-3.5 w-3/4 rounded"></div>
                  <div class="skeleton h-3 w-2/5 rounded"></div>
                </div>
              {/each}
            </div>
          </section>
        {:else if row.metas.length > 0}
          <MediaRow
            title={rowTitles[index]}
            items={row.metas}
            href={resolve(
              `discover?c=${encodeURIComponent(`${row.addonId}|${row.type}|${row.id}`)}`,
            )}
          />
        {/if}
      {/each}
    {/if}
  </div>
</div>
