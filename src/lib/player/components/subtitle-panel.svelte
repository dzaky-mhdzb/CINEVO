<script lang="ts">
	import CaptionsIcon from "@lucide/svelte/icons/captions";
	import CaptionsOffIcon from "@lucide/svelte/icons/captions-off";
	import CheckIcon from "@lucide/svelte/icons/check";
	import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
	import LoaderIcon from "@lucide/svelte/icons/loader-circle";
	import SearchIcon from "@lucide/svelte/icons/search";
	import { Command, Popover } from "bits-ui";
	import { untrack } from "svelte";
	import { Button } from "#lib/components/ui/button/index.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import {
		groupSubtitles,
		searchSubtitleGroups,
	} from "#lib/player/subtitle-groups.js";
	import { delayLabel } from "#lib/player/subtitles.js";
	import type {
		SubtitleAppearance,
		SubtitleOption,
	} from "#lib/player/types.js";
	import {
		SUBTITLE_COLORS,
		SUBTITLE_SIZES,
		type SubtitleSize,
	} from "#lib/settings/ui-settings.js";
	import { cn } from "#lib/utils.js";
	import Hint from "./hint.svelte";

	const sizeLabels: Record<SubtitleSize, () => string> = {
		small: m.subtitle_size_small,
		medium: m.subtitle_size_medium,
		large: m.subtitle_size_large,
	};
	const swatches = SUBTITLE_COLORS;
	const OFF = "off";

	let {
		open,
		options,
		activeCaption,
		pendingCaption,
		failed,
		preferredLanguage = "",
		subtitleSize,
		subtitleColor,
		subtitleBackground,
		subtitleOutline,
		subtitleOffset,
		onOpenChange,
		onSelect,
		onAppearance,
		onNudgeOffset,
	}: {
		open: boolean;
		options: SubtitleOption[];
		activeCaption: string | null;
		pendingCaption: string | null;
		failed: Record<string, true>;
		/** The viewer's subtitle language : its tracks are listed first. */
		preferredLanguage?: string;
		subtitleSize: SubtitleSize;
		subtitleColor: string;
		subtitleBackground: boolean;
		subtitleOutline: boolean;
		subtitleOffset: number;
		onOpenChange: (open: boolean) => void;
		onSelect: (key: string | null) => void;
		onAppearance: (patch: SubtitleAppearance) => void;
		onNudgeOffset: (delta: number) => void;
	} = $props();

	const groups = $derived(
		groupSubtitles(options, preferredLanguage, getLocale()),
	);
	/** The group holding the active track, and the track's number in it. */
	const active = $derived.by(() => {
		for (const group of groups) {
			const index = group.options.findIndex(
				(option) => option.key === activeCaption,
			);
			if (index !== -1) {
				return { group: group.name, number: index + 1 };
			}
		}
		return null;
	});
	const activeName = $derived(
		active
			? m.player_subtitle_sub({ language: active.group, number: active.number })
			: activeCaption,
	);
	const groupValue = (name: string) => `group:${name}`;
	let view = $state<"tracks" | "style">("tracks");
	let search = $state("");
	// Languages first: one opens at a time, on a click, to show its tracks.
	let expanded = $state<string | null>(null);
	const searching = $derived(search.trim() !== "");
	// Searched by language name, not fuzzily: a fuzzy match turned "eng" into
	// Bulgarian and Hungarian, and split a language's header from its tracks.
	const shown = $derived(searchSubtitleGroups(groups, search, getLocale()));
	const showOff = $derived(
		!searching ||
			m
				.player_off()
				.toLocaleLowerCase(getLocale())
				.startsWith(search.trim().toLocaleLowerCase(getLocale())),
	);
	// The highlighted row : the active track's language when the panel opens.
	let highlighted = $state(OFF);

	$effect(() => {
		if (open) {
			view = "tracks";
			search = "";
			expanded = null;
			highlighted = active ? groupValue(active.group) : OFF;
		}
	});

	// Opened upward, the menu would shrink toward the bar as a search narrows
	// the list, pulling the search box out from under the pointer: it keeps the
	// height it had when the search began, measured on the keystroke itself,
	// before the narrowed list renders.
	let content = $state<HTMLElement | null>(null);
	let searchHeight = $state<number | null>(null);
	function holdHeight() {
		if (searchHeight === null && content) {
			searchHeight = content.offsetHeight;
		}
	}
	$effect(() => {
		if (!searching) {
			searchHeight = null;
		}
	});

	// A new query highlights its first result, so Enter picks what's on top.
	$effect(() => {
		if (search.trim() === "") {
			return;
		}
		untrack(() => {
			highlighted = shown[0] ? groupValue(shown[0].name) : OFF;
		});
	});

	function toggle(name: string) {
		expanded = expanded === name ? null : name;
		highlighted = groupValue(name);
	}

	// Focus the search box with a mouse or keyboard; on a touch screen that
	// would throw the keyboard up over the list before anyone asked to type.
	let searchInput = $state<HTMLInputElement | null>(null);
	$effect(() => {
		if (searchInput && window.matchMedia("(pointer: fine)").matches) {
			searchInput.focus();
		}
	});

	function choose(key: string | null) {
		onSelect(key);
		onOpenChange(false);
	}

	// Portalled to `<body>`, the menu would fall out of the top layer while the
	// player's own div is fullscreen and never paint : portal into whatever is
	// fullscreen instead (see `hint.svelte`).
	const target = $derived.by<HTMLElement | string>(() => {
		if (!open) {
			return "body";
		}
		const fullscreen = document.fullscreenElement;
		return fullscreen instanceof HTMLElement &&
			fullscreen !== document.documentElement
			? fullscreen
			: "body";
	});
</script>

<!-- The subtitles button and its menu : opens off the control bar like the
     audio / speed menus, in the same glass, with the track list and the
     appearance settings behind two tabs. -->
<Popover.Root {open} {onOpenChange}>
  <Hint
    label={activeCaption
      ? m.player_subtitles_on_hint({ caption: activeName ?? "" })
      : m.player_subtitles_off_hint()}
  >
    {#snippet child({ props: hintProps })}
      <Popover.Trigger {...hintProps}>
        {#snippet child({ props })}
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.player_subtitles()}
            class={cn(
              "rounded-full hover:bg-white/15 hover:text-white dark:hover:bg-white/15 [&_svg]:size-5",
              activeCaption && "text-primary",
            )}
            {...props}
          >
            {#if activeCaption}
              <CaptionsIcon />
            {:else}
              <CaptionsOffIcon />
            {/if}
          </Button>
        {/snippet}
      </Popover.Trigger>
    {/snippet}
  </Hint>
  <Popover.Portal to={target}>
    <Popover.Content
      align="end"
      side="top"
      sideOffset={52}
      collisionPadding={12}
      bind:ref={content}
      style={searchHeight ? `min-height: ${searchHeight}px` : undefined}
      class="dark z-50 flex max-h-[min(32rem,var(--bits-popover-content-available-height))] w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-3 rounded-2xl bg-transparent bg-linear-to-b from-white/12 to-black/55 p-2.5 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.15),0_24px_60px_-12px_rgb(0_0_0/0.7)] ring-1 ring-white/10 backdrop-blur-2xl backdrop-saturate-150 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-open:slide-in-from-bottom-2 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
    >
        <div class="flex shrink-0 items-center gap-2">
          <span
            class="flex flex-1 items-center gap-1.5 pl-1 text-xs font-semibold tracking-[0.2em] text-white/60 uppercase"
          >
            <CaptionsIcon class="size-3.5" />
            <span class="max-sm:sr-only">{m.player_subtitles()}</span>
          </span>
          <div
            role="group"
            aria-label={m.player_subtitles()}
            class="flex rounded-full bg-white/10 p-0.5 text-xs font-medium"
          >
            {#each [{ value: "tracks", label: m.player_subtitle_tracks() }, { value: "style", label: m.player_appearance() }] as const as tab (tab.value)}
              <button
                type="button"
                aria-pressed={view === tab.value}
                onclick={() => (view = tab.value)}
                class={cn(
                  "rounded-full px-3 py-1.5 transition",
                  view === tab.value
                    ? "bg-white text-black"
                    : "text-white/70 hover:text-white",
                )}
              >
                {tab.label}
              </button>
            {/each}
          </div>
        </div>

        {#if view === "tracks"}
          <Command.Root
            label={m.player_subtitles()}
            bind:value={highlighted}
            shouldFilter={false}
            loop
            class="flex min-h-0 flex-1 flex-col gap-2"
          >
            <div
              class="flex shrink-0 items-center gap-2 rounded-2xl bg-white/10 px-3 focus-within:ring-2 focus-within:ring-white/40"
            >
              <SearchIcon class="size-4 shrink-0 text-white/50" />
              <Command.Input
                bind:value={search}
                placeholder={m.player_subtitles_search()}
                bind:ref={searchInput}
                onbeforeinput={holdHeight}
                class="h-11 w-full min-w-0 border-0 bg-transparent p-0 text-sm text-white shadow-none outline-none placeholder:text-white/40 focus:ring-0"
              />
            </div>

            {#if activeCaption}
              <div
                class="flex shrink-0 items-center justify-between gap-2 rounded-2xl bg-white/5 px-3 py-1.5 text-xs font-medium text-white/60"
              >
                <span>{m.player_timing()}</span>
                <div class="flex items-center gap-2">
                  <Hint label={m.player_subtitles_earlier()}>
                    {#snippet child({ props })}
                      <Button
                        {...props}
                        variant="secondary"
                        size="icon-sm"
                        aria-label={m.player_subtitles_earlier()}
                        onclick={() => onNudgeOffset(-0.5)}
                      >
                        −
                      </Button>
                    {/snippet}
                  </Hint>
                  <span class="w-12 text-center tabular-nums text-white">
                    {delayLabel(subtitleOffset)}
                  </span>
                  <Hint label={m.player_subtitles_later()}>
                    {#snippet child({ props })}
                      <Button
                        {...props}
                        variant="secondary"
                        size="icon-sm"
                        aria-label={m.player_subtitles_later()}
                        onclick={() => onNudgeOffset(0.5)}
                      >
                        +
                      </Button>
                    {/snippet}
                  </Hint>
                </div>
              </div>
            {/if}

            <Command.List
              class="min-h-0 flex-1 overflow-y-auto overscroll-contain scrollbar-thin"
            >
              <Command.Viewport>
                {#if !showOff && shown.length === 0}
                  <p class="px-3 py-8 text-center text-sm text-white/50">
                    {m.player_subtitles_empty()}
                  </p>
                {/if}

                {#if showOff}
                <Command.Item
                  value={OFF}
                  onSelect={() => choose(null)}
                  class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm data-selected:bg-white/10"
                >
                  <span class="flex-1">{m.player_off()}</span>
                  {#if !activeCaption}
                    <CheckIcon class="size-4 shrink-0 text-primary" />
                    <span class="sr-only">{m.player_subtitle_current()}</span>
                  {/if}
                </Command.Item>
                {/if}

                {#each shown as group (group.name)}
                  {@const open = searching || expanded === group.name}
                  {@const current = active?.group === group.name ? active : null}
                  <Command.Item
                    value={groupValue(group.name)}
                    onSelect={() => toggle(group.name)}
                    aria-expanded={open}
                    aria-label={current
                      ? `${group.name}, ${m.player_subtitle_sub({ language: group.name, number: current.number })}`
                      : group.name}
                    class="mt-1 flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm data-selected:bg-white/10"
                  >
                    <ChevronRightIcon
                      class={cn(
                        "size-4 shrink-0 text-white/50 transition-transform",
                        open && "rotate-90",
                      )}
                      aria-hidden="true"
                    />
                    <span class="flex min-w-0 flex-1 flex-col">
                      <span class="truncate font-medium">{group.name}</span>
                      {#if current}
                        <span class="text-xs text-primary">
                          {m.player_subtitle_sub({
                            language: group.name,
                            number: current.number,
                          })}
                        </span>
                      {/if}
                    </span>
                    <span class="text-xs tabular-nums text-white/40">
                      {group.options.length}
                    </span>
                  </Command.Item>
                  {#if open}
                    {#each group.options as option, index (option.key)}
                        {@const active = activeCaption === option.key}
                        <Command.Item
                          value={option.key}
                          onSelect={() => choose(option.key)}
                          class="ml-7 flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 py-1 text-sm data-selected:bg-white/10"
                        >
                          <span class="flex min-w-0 flex-1 flex-col">
                            <span class="flex items-center gap-1.5">
                              <span class="truncate">
                                {m.player_subtitle_sub({
                                  language: group.name,
                                  number: index + 1,
                                })}
                              </span>
                              {#if option.embedded}
                                <span
                                  class="rounded bg-white/10 px-1 text-[10px] font-medium tracking-wide"
                                  >{m.player_subtitle_embedded()}</span
                                >
                              {/if}
                              {#if option.sdh}
                                <span
                                  class="rounded bg-white/10 px-1 text-[10px] font-medium tracking-wide"
                                  >SDH</span
                                >
                              {/if}
                              {#if failed[option.key]}
                                <span
                                  class="rounded bg-destructive/20 px-1 text-[10px] font-medium tracking-wide text-destructive"
                                >
                                  {m.player_subtitle_unavailable()}
                                </span>
                              {/if}
                              {#if pendingCaption === option.key}
                                <LoaderIcon
                                  class="size-3 animate-spin text-white/60"
                                />
                              {/if}
                            </span>
                          </span>
                          {#if active}
                            <CheckIcon class="size-4 shrink-0 text-primary" />
                            <span class="sr-only">{m.player_subtitle_current()}</span>
                          {/if}
                        </Command.Item>
                    {/each}
                  {/if}
                {/each}
              </Command.Viewport>
            </Command.List>
          </Command.Root>
        {:else}
          <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-1 pb-1">
            <div class="flex gap-1.5">
              {#each SUBTITLE_SIZES as size (size)}
                <Button
                  variant={subtitleSize === size ? "default" : "secondary"}
                  size="sm"
                  aria-pressed={subtitleSize === size}
                  onclick={() => onAppearance({ subtitleSize: size })}
                  class="h-10 flex-1 rounded-full"
                >
                  {sizeLabels[size]()}
                </Button>
              {/each}
            </div>
            <div class="flex flex-wrap items-center gap-3">
              {#each swatches as swatch (swatch)}
                <Hint label={m.subtitle_colour({ color: swatch })}>
                  {#snippet child({ props })}
                    <button
                      {...props}
                      type="button"
                      aria-label={m.subtitle_colour({ color: swatch })}
                      aria-pressed={subtitleColor === swatch}
                      onclick={() => onAppearance({ subtitleColor: swatch })}
                      class={cn(
                        "size-9 rounded-full ring-2 ring-offset-2 ring-offset-black transition",
                        subtitleColor === swatch
                          ? "ring-white"
                          : "ring-transparent",
                      )}
                      style={`background-color: ${swatch}`}
                    ></button>
                  {/snippet}
                </Hint>
              {/each}
            </div>
            <Button
              variant="secondary"
              size="sm"
              aria-pressed={subtitleBackground}
              onclick={() =>
                onAppearance({ subtitleBackground: !subtitleBackground })}
              class="h-11 w-full justify-between rounded-2xl"
            >
              {m.player_background_plate()}
              <span
                class={cn(
                  "rounded-full px-2 py-0.5 text-[10px]",
                  subtitleBackground
                    ? "bg-primary/20 text-primary"
                    : "bg-white/10 text-white/60",
                )}
              >
                {subtitleBackground ? m.player_on() : m.player_off()}
              </span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              aria-pressed={subtitleOutline}
              onclick={() => onAppearance({ subtitleOutline: !subtitleOutline })}
              class="h-11 w-full justify-between rounded-2xl"
            >
              {m.player_subtitle_outline()}
              <span
                class={cn(
                  "rounded-full px-2 py-0.5 text-[10px]",
                  subtitleOutline
                    ? "bg-primary/20 text-primary"
                    : "bg-white/10 text-white/60",
                )}
              >
                {subtitleOutline ? m.player_on() : m.player_off()}
              </span>
            </Button>
          </div>
        {/if}
    </Popover.Content>
  </Popover.Portal>
</Popover.Root>
