<script lang="ts">
	import DownloadIcon from "@lucide/svelte/icons/download";
	import TvIcon from "@lucide/svelte/icons/tv";
	import { Button } from "#lib/components/ui/button/index.js";
	import { offersAndroidApp } from "#lib/core/android-app.js";
	import { m } from "#lib/i18n/index.js";
	import { tvMode } from "#lib/tv/tv-mode.svelte.js";
	import { resolve } from "$app/paths";

	const DISMISSED_KEY = "cinevo:tv-app-banner";

	// Only a browser on an Android TV can install the APK (a Samsung or LG
	// set can't), and not the app itself. Read once mounted: it is the
	// device's, never the server's.
	let installable = $state(false);
	let dismissed = $state(true);
	$effect(() => {
		installable = offersAndroidApp();
		try {
			dismissed = localStorage.getItem(DISMISSED_KEY) === "1";
		} catch {
			dismissed = false;
		}
	});

	function later() {
		dismissed = true;
		try {
			localStorage.setItem(DISMISSED_KEY, "1");
		} catch {
			// storage unavailable: hidden for this visit
		}
	}
</script>

{#if tvMode.active && installable && !dismissed}
  <section
    class="mb-8 flex flex-col gap-4 rounded-2xl bg-muted/60 p-6 ring-1 ring-foreground/10 md:flex-row md:items-center md:gap-6"
    aria-labelledby="tv-app-title"
  >
    <span class="grid size-12 shrink-0 place-items-center rounded-full bg-primary/15 text-primary">
      <TvIcon class="size-6" />
    </span>
    <div class="flex flex-1 flex-col gap-1">
      <h2 id="tv-app-title" class="text-lg font-medium">{m.tv_app_title()}</h2>
      <p class="text-sm text-pretty text-muted-foreground">{m.tv_app_body()}</p>
    </div>
    <div class="flex shrink-0 flex-wrap gap-3">
      <!-- `download`: an endpoint, not a page, so the router leaves it alone. -->
      <Button href={resolve("apk")} download size="lg" class="rounded-lg">
        <DownloadIcon data-icon="inline-start" />{m.tv_app_download()}
      </Button>
      <Button variant="secondary" size="lg" class="rounded-lg" onclick={later}>{m.tv_app_later()}</Button>
    </div>
  </section>
{/if}
