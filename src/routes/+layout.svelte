<script lang="ts">
	import "./layout.css";
	import { ModeWatcher, mode } from "mode-watcher";
	import TopLoadingBar from "#lib/components/chrome/top-loading-bar.svelte";
	import { Toaster } from "#lib/components/ui/sonner/index.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { theme } from "#lib/settings/theme.svelte.js";
	import { tvMode } from "#lib/tv/tv-mode.svelte.js";
	import { browser } from "$app/env";
	import { beforeNavigate, onNavigate } from "$app/navigation";
	import { page } from "$app/state";

	let { children } = $props();

	// Each page owns its title segment; clear it between pages so one that sets
	// nothing shows the bare app name rather than the previous page's title.
	beforeNavigate(({ shallow }) => {
		if (shallow) {
			return;
		}

		return pageTitle.set(null);
	});
	// A page's load can name the whole title (the sign-in page's headline for
	// search results): unlike `pageTitle`, that one is server-rendered.
	const title = $derived(page.data.documentTitle ?? pageTitle.full);
	$effect(() => {
		document.title = title;
	});

	// A TV remote: arrow keys move focus, Back closes what is open first.
	$effect(() => tvMode.install());

	// The phone's status bar (Android) takes the app's background, in the app's mode.
	$effect(() => {
		if (!mode.current) {
			return;
		}
		const amoled = theme.ready
			? theme.current.darkStyle === "amoled"
			: document.documentElement.dataset.amoled === "true";
		document
			.querySelector('meta[name="theme-color"]')
			?.setAttribute(
				"content",
				mode.current === "light" ? "#ffffff" : amoled ? "#000000" : "#080d18",
			);
	});

	// Guards a race that leaves the browser painting a stale page: if a second
	// navigation starts while a view transition is still running, Chromium can
	// keep the previous transition's `::view-transition-old` snapshot on top of
	// the (already updated) DOM : the URL changes but the old page stays visible.
	let activeTransition: { skipTransition: () => void } | null = null;

	onNavigate((navigation) => {
		if (navigation.shallow) {
			return;
		}

		if (!browser || typeof document.startViewTransition !== "function") {
			return;
		}

		// Drop any in-flight transition before starting the next one.
		activeTransition?.skipTransition();

		return new Promise((resolve) => {
			// Never let the transition machinery stall a navigation: if the update
			// callback hasn't run within a couple of frames, resolve anyway and
			// skip the animation. `onNavigate` blocks the nav until this settles.
			let settled = false;
			const done = () => {
				if (!settled) {
					settled = true;
					resolve();
				}
			};
			const failsafe = setTimeout(() => {
				done();
				activeTransition?.skipTransition();
			}, 250);

			const transition = document.startViewTransition(async () => {
				clearTimeout(failsafe);
				done();
				// `navigation.complete` rejects when the navigation is superseded or
				// aborted : swallow it so the update callback still settles and the
				// transition pseudo-elements are torn down cleanly.
				await navigation.complete.catch(() => undefined);
			});
			activeTransition = transition;
			void transition.finished.finally(() => {
				if (activeTransition === transition) {
					activeTransition = null;
				}
			});
		});
	});
</script>

<svelte:head>
      <title>{title}</title>
</svelte:head>

<TopLoadingBar />
<ModeWatcher />
<Toaster
  closeButton
  offset={{ bottom: "var(--toast-bottom)" }}
  mobileOffset={{ bottom: "var(--toast-bottom)" }}
/>

{@render children()}
