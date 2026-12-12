<script lang="ts">
	import { Button } from "#lib/components/ui/button/index.js";
	import { Checkbox } from "#lib/components/ui/checkbox/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import { languageName } from "#lib/player/format.js";
	import { theme } from "#lib/settings/theme.svelte.js";
	import type { SubtitleOption } from "#lib/watch/watch-data.js";
	import {
		defaultSubtitlePick,
		MAX_DOWNLOAD_SUBTITLES,
		orderSubtitleChoices,
	} from "./subtitles.ts";

	/**
	 * Which subtitles go along with a download: every one the addons offer, the
	 * viewer's language first and its first option ticked.
	 */
	let {
		open = $bindable(false),
		title,
		options,
		onconfirm,
	}: {
		open?: boolean;
		title: string;
		options: SubtitleOption[];
		onconfirm: (chosen: SubtitleOption[]) => void;
	} = $props();

	const locale = getLocale();
	const name = (lang: string) => languageName(lang, locale);
	const preferred = $derived(theme.current.subtitleLanguage);
	const ordered = $derived(orderSubtitleChoices(options, preferred, name));

	// The URLs ticked: an addon's own subtitle ids can repeat.
	let picked = $state<string[]>([]);
	$effect(() => {
		if (open) {
			picked = defaultSubtitlePick(ordered, preferred);
		}
	});
	const full = $derived(picked.length >= MAX_DOWNLOAD_SUBTITLES);

	// Two in one language are told apart by a number (and their addon, shown
	// beside them).
	function labelOf(option: SubtitleOption): string {
		const sameLanguage = ordered.filter((other) => other.lang === option.lang);
		return sameLanguage.length > 1
			? `${name(option.lang)} ${sameLanguage.indexOf(option) + 1}`
			: name(option.lang);
	}

	function toggle(url: string, on: boolean) {
		picked = on ? [...picked, url] : picked.filter((entry) => entry !== url);
	}

	function confirm() {
		const chosen = ordered.filter((option) => picked.includes(option.url));
		open = false;
		onconfirm(chosen);
	}
</script>

<Dialog.Root bind:open>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{m.downloads_subtitles_title()}</Dialog.Title>
      <Dialog.Description>{m.downloads_subtitles_description({ title })}</Dialog.Description>
    </Dialog.Header>
    <fieldset class="-mx-2 flex max-h-[50vh] flex-col gap-0.5 overflow-y-auto">
      <legend class="sr-only">{m.downloads_subtitles_title()}</legend>
      {#each ordered as option (option.url)}
        {@const checked = picked.includes(option.url)}
        <label
          class="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted has-disabled:cursor-default has-disabled:opacity-50"
        >
          <Checkbox
            {checked}
            disabled={!checked && full}
            onCheckedChange={(value) => toggle(option.url, value === true)}
          />
          <span class="flex-1 truncate">{labelOf(option)}</span>
          {#if option.sdh}
            <span class="font-mono text-xs text-muted-foreground">{m.downloads_subtitles_sdh()}</span>
          {/if}
          <span class="max-w-[40%] truncate text-xs text-muted-foreground">{option.addonName}</span>
        </label>
      {/each}
    </fieldset>
    {#if full}
      <p class="text-xs text-muted-foreground">
        {m.downloads_subtitles_limit({ count: MAX_DOWNLOAD_SUBTITLES })}
      </p>
    {/if}
    <Dialog.Footer>
      <Button variant="ghost" onclick={() => (open = false)}>{m.common_cancel()}</Button>
      <Button onclick={confirm}>
        {#if picked.length === 0}
          {m.downloads_subtitles_confirm_none()}
        {:else if picked.length === 1}
          {m.downloads_subtitles_confirm_one()}
        {:else}
          {m.downloads_subtitles_confirm({ count: picked.length })}
        {/if}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
