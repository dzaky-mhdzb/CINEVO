<script lang="ts">
	import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
	import WrenchIcon from "@lucide/svelte/icons/wrench";
	import { Button } from "#lib/components/ui/button/index.js";
	import { APP_NAME } from "#lib/core/brand.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";

	let { data } = $props();

	pageTitle.set(m.maintenance_title());
</script>

<main class="grid min-h-dvh place-items-center px-6 py-12">
  <section
    aria-labelledby="maintenance-title"
    class="flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-foreground/10 bg-card/70 p-8 text-center shadow-xl backdrop-blur"
  >
    <img alt={APP_NAME} src="/logo-text.webp" width={139} height={35} class="hidden dark:block" />
    <img alt={APP_NAME} src="/logo-text-dark.webp" width={139} height={35} class="dark:hidden" />
    <span class="grid size-16 place-items-center rounded-2xl bg-primary/15 text-primary">
      <WrenchIcon class="size-8" aria-hidden="true" />
    </span>
    <div class="flex flex-col gap-2">
      <h1 id="maintenance-title" class="text-2xl font-medium tracking-tight">
        {m.maintenance_title()}
      </h1>
      <!-- The admin's own words: shown as written, line breaks kept. -->
      <p class="whitespace-pre-line text-muted-foreground">{data.message}</p>
    </div>
    <Button href="" data-sveltekit-reload class="rounded-full">
      <RefreshCwIcon aria-hidden="true" />
      {m.maintenance_retry()}
    </Button>
  </section>
</main>
