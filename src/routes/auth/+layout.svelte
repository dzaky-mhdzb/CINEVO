<script lang="ts">
	import TvAppBanner from "#lib/components/chrome/tv-app-banner.svelte";
	import {
		APP_DESCRIPTION,
		APP_HEADLINE,
		APP_NAME,
		APP_PITCH,
	} from "#lib/core/brand.js";
	import { m } from "#lib/i18n/index.js";
	import { forgetLocalData } from "#lib/sync/local-data.js";
	import { page } from "$app/state";
	import PosterWall from "./poster-wall.svelte";

	let { children } = $props();

	// The only pages a crawler reaches: everything else redirects here. The
	// canonical drops `?redirectTo=` so every variant counts as one page.
	const canonical = $derived(`${page.url.origin}${page.url.pathname}`);

	// Structured data: tells Google the site's name and logo for its results.
	// `<` is escaped so no value can close the script tag early.
	const structuredData = $derived(
		JSON.stringify([
			{
				"@context": "https://schema.org",
				"@type": "WebSite",
				name: APP_NAME,
				url: `${page.url.origin}/`,
			},
			{
				"@context": "https://schema.org",
				"@type": "Organization",
				name: APP_NAME,
				url: `${page.url.origin}/`,
				logo: `${page.url.origin}/icon-512.png`,
			},
		]).replaceAll("<", "\\u003c"),
	);

	// Reaching any auth screen means there is no valid session (the load
	// redirects anyone who has one), so this is where every way of losing one
	// converges: sign-out, an expired refresh token, an eviction by the
	// instance lock. Clearing cookies leaves the IndexedDB mirror and the
	// unflushed write queue behind for whoever signs in next; this is what
	// takes them.
	$effect(() => {
		void forgetLocalData();
	});
</script>

<svelte:head>
  <meta name="description" content={APP_DESCRIPTION} />
  <link rel="canonical" href={canonical} />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content={APP_NAME} />
  <meta property="og:title" content={APP_HEADLINE} />
  <meta property="og:description" content={APP_DESCRIPTION} />
  <meta property="og:url" content={canonical} />
  <meta property="og:image" content={`${page.url.origin}/icon-512.png`} />
  <meta name="twitter:card" content="summary" />
  {@html `<script type="application/ld+json">${structuredData}</script>`}
</svelte:head>

<!--
	The auth screens sit outside the profile-gated app, so there's no stored theme
	to seed from : pin them to the dark palette + the default accent so the CTA
	carries the brand colour. The poster wall is the only colour on the screen.
-->
<div
  class="dark relative grid min-h-svh w-full overflow-hidden bg-background text-foreground md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]"
  data-accent="cinevo"
  data-auth-screen
>
  <section class="relative flex min-h-64 flex-col justify-end overflow-hidden p-6 md:min-h-svh md:p-12 lg:p-16">
    <PosterWall />
    <div class="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-linear-to-t from-background/90 via-background/50 to-transparent"></div>
    <div class="relative flex flex-col gap-4">
      <img src="/logo-text.webp" alt={APP_NAME} width={132} class="drop-shadow md:w-40" />
      <p class="text-4xl font-medium tracking-[-0.03em] text-balance md:text-5xl lg:text-6xl">
        {m.auth_tagline()}
      </p>
      <p class="max-w-md text-base text-pretty text-white/75 md:text-lg">{APP_PITCH}</p>
    </div>
  </section>

  <main class="relative flex flex-col justify-center px-4 pb-10 sm:px-10 md:py-12 lg:px-16 xl:px-24">
    <TvAppBanner />
    {@render children()}
  </main>
</div>
