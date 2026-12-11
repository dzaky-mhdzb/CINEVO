<script lang="ts" module>
	// One row: the primary CTA, at most one labelled secondary next to it, and
	// any further actions as square icon buttons (their label is `sr-only`
	// inside, plus a `title` for the pointer).
	export const heroPrimary =
		"h-12 gap-2 rounded-lg bg-white px-6 text-base text-black hover:bg-white/90 has-data-[icon=inline-start]:pl-5 has-data-[icon=inline-end]:pr-5";
	export const heroSecondary =
		"glass-button h-12 gap-2 rounded-lg px-5 text-sm has-data-[icon=inline-start]:pl-4";
	export const heroIcon =
		"glass-button size-12 rounded-lg px-0 has-data-[icon=inline-start]:pl-0 [&_svg:not([class*='size-'])]:size-5";
</script>

<script lang="ts">
	import CalendarClockIcon from "@lucide/svelte/icons/calendar-clock";
	import { mode } from "mode-watcher";
	import type { Snippet } from "svelte";
	import { backdropSrcset } from "#lib/core/images.js";
	import { prefersReducedMotion } from "#lib/core/motion.js";
	import { theme } from "#lib/settings/theme.svelte.js";
	import { heroPresence } from "./hero-presence.svelte.ts";
	import ImdbRating from "./imdb-rating.svelte";

	let {
		title,
		logo = null,
		background = null,
		poster = null,
		eyebrow = null,
		description = null,
		rating = null,
		year = null,
		runtime = null,
		genres = [],
		flag = null,
		network = null,
		notice = null,
		showPoster = false,
		headingLevel = 1,
		actions,
		overlay,
	}: {
		title: string;
		logo?: string | null;
		background?: string | null;
		poster?: string | null;
		eyebrow?: string | null;
		description?: string | null;
		rating?: string | null;
		year?: string | null;
		runtime?: string | null;
		genres?: string[];
		/** Small status pill shown before the meta line (e.g. "Watched"). */
		flag?: string | null;
		/** Official streaming home, e.g. "Prime Video" : shown as an accent chip. */
		network?: string | null;
		/** One line under the meta row, e.g. when the next episode airs. */
		notice?: string | null;
		showPoster?: boolean;
		/** Heading level for the title. Home demotes it to 2 (a stable `sr-only`
		 *  "Home" `h1` owns the page heading there). */
		headingLevel?: 1 | 2;
		actions?: Snippet;
		/** Rendered inside the hero `<section>` : e.g. carousel dots. */
		overlay?: Snippet;
	} = $props();

	const headingTag = $derived(`h${headingLevel}` as "h1" | "h2");

	// Tells the app header it is floating over dark media.
	$effect(() => heroPresence.enter());

	// The `.dark` scope below re-declares every dark-palette token : including
	// `--background` (shadowing the AMOLED override) and `--primary`/`--ring`
	// (shadowing the chosen accent colour) : because both of those overrides
	// are plain attribute selectors that only re-match an element that itself
	// carries the attribute. Mirror both here so the hero doesn't silently
	// fall back to dim dark-grey backgrounds and a neutral (grey/white)
	// accent instead of the real ones.
	const amoled = $derived(theme.current.darkStyle === "amoled");
	const accent = $derived(theme.current.accent);
	// Bleeding the hero's fade into the *real* page colour only reads well
	// when that colour is already dark-ish (dark / AMOLED) : against a light
	// page it's a much bigger jump and a gradient there looks muddy, not
	// seamless. Light mode keeps a clean, deliberate cut instead.
	const bleedIntoPage = $derived(mode.current === "dark");

	// How far the page has scrolled, for the parallax : capped (the hero is
	// long gone by then) and zero under reduced motion.
	let scrollY = $state(0);
	const parallax = $derived(
		prefersReducedMotion() ? 0 : Math.min(Math.max(scrollY, 0), 900),
	);

	let logoBroken = $state(false);
	$effect(() => {
		void logo;
		logoBroken = false;
	});

	// Blur-up: the poster (small, usually already cached) shows blurred until the
	// full backdrop paints, then the backdrop fades in over it. Sync the flag from
	// the element : a reused `<img>` whose `src` didn't change fires no new `load`
	// event, which would otherwise leave the backdrop stuck at `opacity-0`.
	let backdropEl = $state<HTMLImageElement>();
	let backdropLoaded = $state(false);
	$effect(() => {
		void background;
		backdropLoaded = Boolean(
			backdropEl?.complete && backdropEl.naturalWidth > 0,
		);
	});
</script>

<svelte:window bind:scrollY />

<!-- `dark` scopes the scrims + copy to the dark palette regardless of the app
     theme : a cinematic backdrop is dark media either way, and a white scrim
     over it (light mode) washed the image to a grey smear. That also shadows
     `--background` itself though, so capture the *real* ambient page colour
     here, outside the `.dark` rescope, and use it (not the forced-dark token)
     for the strip that has to match the page content below. -->
<div style="--hero-page-bg: var(--background)">
  <section
    class="dark relative isolate mx-[calc(50%-50vw)] -mt-(--shell-top) overflow-hidden text-foreground"
    data-amoled={amoled ? "true" : undefined}
    data-accent={accent}
  >
    <!-- On a dark page, fades out at the bottom so the page runs on under it
         with no seam. Not in light mode : the hero stays dark there, and
         fading it into white would wash out the text sitting on it. -->
    <div
      class={`absolute inset-0 -z-10 ${bleedIntoPage ? "mask-[linear-gradient(to_bottom,black_70%,transparent)]" : ""}`}
    >
      <!-- Parallax: the art drifts at under half the scroll speed, like the
           Nuvio app's home. The scrims below stay put. -->
      <div
        class="absolute inset-0 will-change-transform"
        style={`transform: translate3d(0, ${parallax * 0.4}px, 0)`}
      >
      {#if background}
        {@const bd = backdropSrcset(background)}
        {#if poster && !backdropLoaded}
          <img
            src={poster}
            alt=""
            class="absolute inset-0 size-full scale-110 object-cover object-top blur-2xl saturate-150"
          />
        {/if}
        <img
          bind:this={backdropEl}
          src={background}
          srcset={bd?.srcset}
          sizes={bd?.sizes}
          alt=""
          fetchpriority="high"
          onload={() => (backdropLoaded = true)}
          class={`animate-hero-zoom size-full object-cover object-top transition-opacity duration-700 ${backdropLoaded ? "opacity-100" : "opacity-0"}`}
        />
      {:else if poster}
        <img
          src={poster}
          alt=""
          class="size-full scale-110 object-cover object-top blur-3xl saturate-150"
        />
      {:else}
        <div class="size-full bg-linear-to-br from-muted to-background"></div>
      {/if}
      </div>
      <!-- Accent bloom rising from the lower-left, where the title sits. Sits
         BELOW the fade-to-background layers so the solid strip at the very
         bottom stays pure `background` : otherwise the glow bleeds through it
         and seams against the page content below. -->
      <div
        class="absolute -bottom-1/3 left-0 h-2/3 w-2/3 opacity-50 blur-3xl"
        style="background: radial-gradient(closest-side, color-mix(in oklch, var(--primary) 24%, transparent), transparent)"
      ></div>
      <!-- Vertical bleed: solid page background for the bottom third, fading up to
         clear so the image melds seamlessly into the page below. -->
      <div
        class="absolute inset-0 bg-linear-to-t from-background from-15% via-background/45 via-55% to-transparent to-90%"
      ></div>
      <div
        class="absolute inset-0 bg-linear-to-r from-background/90 via-background/40 to-transparent"
      ></div>
      <div
        class="absolute inset-x-0 top-0 h-24 bg-linear-to-b from-background/60 to-transparent"
      ></div>
      {#if bleedIntoPage}
        <!-- Dark / AMOLED only : bridges the forced-dark solid strip above into
           the *real* ambient page colour right at the very edge. Skipped in
           light mode: the jump to white is too big for a gradient to read as
           anything but muddy, so that stays a clean, deliberate cut. -->
        <div
          class="absolute inset-x-0 bottom-0 h-[12%] bg-linear-to-t from-(--hero-page-bg) to-transparent"
        ></div>
      {/if}
    </div>

    <div
      data-tv-gutter
      class="mx-auto flex items-end gap-8 px-6 pt-32 pb-12 max-md:min-h-[88svh] lg:min-h-[72vh] lg:pb-14"
      style={parallax ? `opacity: ${Math.max(0, 1 - parallax / 600)}` : undefined}
    >
      {#if showPoster && poster}
        <div
          class="hidden w-52 shrink-0 overflow-hidden rounded-2xl shadow-[0_30px_60px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/10 lg:block"
        >
          <img
            src={poster}
            alt={title}
            class="aspect-2/3 size-full object-cover"
          />
        </div>
      {/if}

      <!-- Fades out at once when this hero is the carousel slide on its way
           out (`data-leaving` on its wrapper), so only the backdrops cross. -->
      <div
        class="flex max-w-2xl flex-col gap-4 transition-opacity duration-150 in-data-leaving:opacity-0"
      >
        {#if eyebrow}
          <span
            class="animate-hero-rise text-sm font-medium text-white/70"
          >
            {eyebrow}
          </span>
        {/if}

        {#if logo && !logoBroken}
          <img
            src={logo}
            alt={title}
            onerror={() => (logoBroken = true)}
            class="animate-hero-rise max-h-24 max-w-xs self-start object-contain object-left drop-shadow-lg [--rise-delay:60ms] lg:max-h-36 lg:max-w-md"
          />
          <svelte:element this={headingTag} class="sr-only"
            >{title}</svelte:element
          >
        {:else}
          <svelte:element
            this={headingTag}
            class="animate-hero-rise text-4xl font-semibold tracking-[-0.03em] text-balance drop-shadow-md [--rise-delay:60ms] lg:text-6xl"
          >
            {title}
          </svelte:element>
        {/if}

        {#if flag || network || rating || year || runtime || genres.length > 0}
          <div
            class="animate-hero-rise flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-foreground/70 [--rise-delay:120ms]"
          >
            {#if flag}
              <span class="text-accent-label">{flag}</span>
            {/if}
            {#if network}
              <span class="text-foreground">{network}</span>
            {/if}
            {#if rating}
              <ImdbRating {rating} size="md" label class="text-foreground" />
            {/if}
            {#if year}<span>{year}</span>{/if}
            {#if runtime}<span>{runtime}</span>{/if}
            {#if genres.length > 0}
              <span>{genres.slice(0, 3).join(" · ")}</span>
            {/if}
          </div>
        {/if}

        {#if notice}
          <p class="animate-hero-rise flex items-center gap-1.5 text-sm font-medium text-foreground [--rise-delay:150ms]">
            <CalendarClockIcon class="size-4 shrink-0 text-primary" aria-hidden="true" />
            {notice}
          </p>
        {/if}

        {#if description}
          <p
            class="animate-hero-rise line-clamp-3 max-w-xl text-sm leading-relaxed text-foreground/80 [--rise-delay:180ms] lg:text-base"
          >
            {description}
          </p>
        {/if}

        {#if actions}
          <div class="animate-hero-rise mt-2 flex w-full flex-wrap items-center gap-2 [--rise-delay:240ms]">
            {@render actions()}
          </div>
        {/if}
      </div>
    </div>

    {#if overlay}
      {@render overlay()}
    {/if}
  </section>
</div>
