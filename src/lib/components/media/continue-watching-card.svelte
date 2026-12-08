<script lang="ts">
	import DownloadIcon from "@lucide/svelte/icons/download";
	import InfoIcon from "@lucide/svelte/icons/info";
	import PlayIcon from "@lucide/svelte/icons/play";
	import Trash2Icon from "@lucide/svelte/icons/trash-2";
	import { toast } from "svelte-sonner";
	import ActionMenu, {
		type MenuAction,
	} from "#lib/components/chrome/action-menu.svelte";
	import { downloads } from "#lib/downloads/manager.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { sync } from "#lib/sync/store.svelte.js";
	import { formatRemaining } from "#lib/watch/runtime.js";
	import { goto } from "$app/navigation";
	import { resolve } from "$app/paths";

	let {
		item,
		onClear,
	}: {
		item: {
			id: string;
			type: string;
			name: string;
			background: string | null;
			videoId: string;
			season: number | null;
			episode: number | null;
			episodeTitle?: string | null;
			progress: number;
			remainingMs: number;
		};
		onClear?: (id: string) => void;
	} = $props();

	const detailHref = $derived(
		resolve(
			`detail/${encodeURIComponent(item.type)}/${encodeURIComponent(item.id)}`,
		),
	);
	const playHref = $derived(
		resolve(
			`player/${encodeURIComponent(item.type)}/${encodeURIComponent(item.videoId)}`,
		),
	);
	const started = $derived(item.progress >= 0.01);
	const downloaded = $derived(downloads.find(item.videoId)?.status === "done");

	// The Continue-watching row re-publishes fresh `item` objects on every sync
	// tick, so this effect re-runs constantly. A reused `<img>` with an unchanged
	// `src` fires no new `load` event : read `complete` off the element instead of
	// waiting on `onload`, or the art gets stuck behind its skeleton forever.
	let bgEl = $state<HTMLImageElement>();
	let bgLoaded = $state(false);
	$effect(() => {
		void item.background;
		bgLoaded = Boolean(bgEl?.complete && bgEl.naturalWidth > 0);
	});

	function clearProgress() {
		sync.clearProgress({
			contentId: item.id,
			season: item.season,
			episode: item.episode,
		});
		onClear?.(item.id);
		toast.success(m.media_cw_removed({ title: item.name }));
	}

	const menuActions = $derived<MenuAction[]>([
		{
			label: started ? m.common_resume() : m.common_play(),
			icon: PlayIcon,
			onSelect: () => goto(playHref),
		},
		{
			label: m.media_view_details(),
			icon: InfoIcon,
			onSelect: () => goto(detailHref),
		},
		{
			label: m.media_remove_from_row(),
			icon: Trash2Icon,
			separator: true,
			onSelect: clearProgress,
		},
	]);
</script>

<ActionMenu title={item.name} actions={menuActions}>
    <div
      class="group/cw relative aspect-video w-72 shrink-0 content-auto overflow-hidden rounded-xl bg-muted ring-1 ring-border transition-shadow duration-200 hover:ring-foreground/30 dark:ring-white/10 dark:hover:ring-white/30"
    >
      <div
        class="absolute inset-0 bg-linear-to-br from-muted via-muted to-background"
      ></div>
      {#if item.background && !bgLoaded}
        <div class="skeleton absolute inset-0"></div>
      {/if}
      {#if item.background}
        <img
          bind:this={bgEl}
          src={item.background}
          alt=""
          loading="lazy"
          decoding="async"
          onload={() => (bgLoaded = true)}
          class={`relative size-full object-cover [transition:opacity_500ms_ease-out] ${bgLoaded ? "opacity-100" : "opacity-0"}`}
        />
      {/if}
      <div
        class="absolute inset-0 bg-linear-to-t from-black/85 via-black/25 to-transparent"
      ></div>

      {#if downloaded}
        <span
          class="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md"
        >
          <DownloadIcon class="size-3" aria-hidden="true" />
          {m.media_downloaded()}
        </span>
      {/if}

      <span
        class={`pointer-events-none absolute top-2 right-2 z-10 rounded-md bg-black/60 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md ${started ? "font-mono tabular-nums" : ""}`}
      >
        {started ? formatRemaining(item.remainingMs) : m.media_not_started()}
      </span>

      <!-- Whole card opens details; the play button (a sibling, higher layer)
			     goes straight to the player. -->
      <a
        href={detailHref}
        aria-label={item.name}
        data-sveltekit-preload-data="hover"
        class="absolute inset-0"
      ></a>

      <a
        href={playHref}
        aria-label={started
          ? m.media_resume_title({ title: item.name })
          : m.media_play_title({ title: item.name })}
        class="absolute top-1/2 left-1/2 z-10 flex size-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white opacity-100 ring-1 ring-white/25 backdrop-blur-md transition-[background-color,opacity] hover:bg-white/25 sm:pointer-events-none sm:opacity-0 sm:group-hover/cw:pointer-events-auto sm:group-hover/cw:opacity-100 sm:group-focus-within/cw:pointer-events-auto sm:group-focus-within/cw:opacity-100"
      >
        <PlayIcon class="size-5 translate-x-px fill-white" />
      </a>

      <div
        class="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-2 p-3"
      >
        <div class="min-w-0">
          {#if item.season != null && item.episode != null}
            <p class="text-xs font-medium text-white/80">
              {m.media_episode_prefix({ season: item.season, episode: item.episode })}
            </p>
          {/if}
          <p class="truncate text-sm font-medium text-white">{item.name}</p>
          {#if item.episodeTitle}
            <p class="truncate text-xs text-white/70">{item.episodeTitle}</p>
          {/if}
        </div>
        <div class="h-0.5 overflow-hidden rounded-full bg-white/20">
          <div
            class="h-full rounded-full bg-primary"
            style={`width: ${item.progress * 100}%`}
          ></div>
        </div>
      </div>
    </div>
</ActionMenu>
