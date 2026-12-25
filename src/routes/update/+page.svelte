<script lang="ts">
	import DownloadIcon from "@lucide/svelte/icons/download";
	import { Button } from "#lib/components/ui/button/index.js";
	import { APP_NAME } from "#lib/core/brand.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { resolve } from "$app/paths";

	pageTitle.set(m.app_update_title());
</script>

<!-- Where an Android app older than the published one is held (`app-gate.ts`). -->
<main class="grid min-h-dvh place-items-center px-6 py-12">
  <section
    aria-labelledby="update-title"
    class="flex w-full max-w-md flex-col items-center gap-6 text-center"
  >
    <img alt={APP_NAME} src="/logo-text.webp" width={139} height={35} class="hidden dark:block" />
    <img alt={APP_NAME} src="/logo-text-dark.webp" width={139} height={35} class="dark:hidden" />
    <div class="flex flex-col gap-2">
      <h1 id="update-title" class="text-2xl font-medium tracking-tight">{m.app_update_title()}</h1>
      <p class="text-muted-foreground">{m.app_update_body()}</p>
    </div>
    <!-- svelte-ignore a11y_autofocus -- the one thing to press, on a TV's remote too -->
    <Button href={resolve("apk")} download autofocus size="lg" class="rounded-lg">
      <DownloadIcon aria-hidden="true" />
      {m.app_update_action()}
    </Button>
  </section>
</main>
