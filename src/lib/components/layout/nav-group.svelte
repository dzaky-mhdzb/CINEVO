<script lang="ts">
	import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
	import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
	import type { Component } from "svelte";

	/** A row links somewhere (`href`) or runs an action (`onclick`). */
	export interface NavRow {
		label: string;
		description?: string;
		icon: Component;
		href?: string;
		/** `href` is another site's: it opens in a new tab. */
		external?: boolean;
		onclick?: () => void;
	}

	let { title, rows }: { title?: string; rows: NavRow[] } = $props();
</script>

{#snippet content(row: NavRow)}
  <span
    class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-foreground/6 text-muted-foreground"
  >
    <row.icon class="size-5" />
  </span>
  <span class="flex min-w-0 flex-1 flex-col">
    <span class="font-semibold">{row.label}</span>
    {#if row.description}
      <span class="truncate text-sm text-muted-foreground">{row.description}</span>
    {/if}
  </span>
  {#if row.href && row.external}
    <ExternalLinkIcon class="size-4 shrink-0 text-muted-foreground" />
  {:else if row.href}
    <ChevronRightIcon class="size-4 shrink-0 text-muted-foreground" />
  {/if}
{/snippet}

<section class="flex flex-col gap-2">
  {#if title}
    <h2
      class="px-1 text-sm font-medium text-muted-foreground"
    >
      {title}
    </h2>
  {/if}
  <ul class="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
    {#each rows as row (row.href ?? row.label)}
      <li>
        {#if row.href}
          <a
            href={row.href}
            target={row.external ? "_blank" : undefined}
            rel={row.external ? "noopener noreferrer" : undefined}
            class="flex items-center gap-4 px-4 py-3.5 transition-colors active:bg-foreground/5"
          >
            {@render content(row)}
          </a>
        {:else}
          <button
            type="button"
            onclick={row.onclick}
            class="flex w-full items-center gap-4 px-4 py-3.5 text-left transition-colors active:bg-foreground/5"
          >
            {@render content(row)}
          </button>
        {/if}
      </li>
    {/each}
  </ul>
</section>
