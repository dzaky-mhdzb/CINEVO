<script lang="ts">
	import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
	import { Button } from "#lib/components/ui/button/index.js";
	import { APP_NAME } from "#lib/core/brand.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { page } from "$app/state";

	/**
	 * The phone's browser, back from Google for the Android app: hands the
	 * sign-in to the app (`cinevo://google?code=…`, which only the app's own
	 * WebView can redeem) and stays signed out itself. Outside `/auth`, whose
	 * layout would send a browser that is signed in elsewhere straight home.
	 */

	pageTitle.set(m.open_app_title());

	const code = $derived(page.url.searchParams.get("code") ?? "");
	// An intent link: Chrome, Samsung Internet and Firefox open the app from it.
	const appHref = $derived(
		code
			? `intent://google?code=${encodeURIComponent(code)}#Intent;scheme=cinevo;end`
			: null,
	);

	$effect(() => {
		if (appHref) {
			location.href = appHref;
		}
	});
</script>

<main class="grid min-h-dvh place-items-center px-6 py-12">
  <section
    aria-labelledby="open-app-title"
    class="flex w-full max-w-md flex-col items-center gap-6 rounded-3xl border border-foreground/10 bg-card/70 p-8 text-center shadow-xl backdrop-blur"
  >
    <img alt={APP_NAME} src="/logo-text.webp" width={139} height={35} class="hidden dark:block" />
    <img alt={APP_NAME} src="/logo-text-dark.webp" width={139} height={35} class="dark:hidden" />
    <div class="flex flex-col gap-2">
      <h1 id="open-app-title" class="text-2xl font-medium tracking-tight">
        {m.open_app_title()}
      </h1>
      <p class="text-muted-foreground">
        {appHref ? m.open_app_body() : m.open_app_missing()}
      </p>
    </div>
    {#if appHref}
      <!-- An app link, not a page of this site: no `resolve`. -->
      <Button href={appHref} class="rounded-full" data-sveltekit-reload>
        <ExternalLinkIcon aria-hidden="true" />
        {m.open_app_button()}
      </Button>
    {/if}
  </section>
</main>
