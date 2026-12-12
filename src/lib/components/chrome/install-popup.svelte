<script lang="ts">
	import XIcon from "@lucide/svelte/icons/x";
	import { fly } from "svelte/transition";
	import { Button } from "#lib/components/ui/button/index.js";
	import { insideAndroidApp, offersAndroidApp } from "#lib/core/android-app.js";
	import { APP_NAME } from "#lib/core/brand.js";
	import { reduced } from "#lib/core/motion.js";
	import { m } from "#lib/i18n/index.js";
	import { insideDesktopApp } from "#lib/player/desktop-mpv.js";
	import {
		installPrompt,
		onIos,
		runningInstalled,
	} from "./install-prompt.svelte.ts";

	/**
	 * Offers to install the app, once the page has settled: where the browser
	 * has an install offer (Chromium), or on an iPhone or iPad, where the
	 * dialog shows the Share menu steps. "Not now" keeps it away for a while.
	 */
	const KEY = "cinevo:install-popup";
	const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
	const DELAY_MS = 4000;

	let ready = $state(false);
	let ios = $state(false);
	let dismissed = $state(false);
	const visible = $derived(
		ready && !dismissed && (ios || installPrompt.available),
	);

	$effect(() => {
		if (insideDesktopApp() || insideAndroidApp() || runningInstalled()) {
			return;
		}
		let last = 0;
		try {
			last = Number(localStorage.getItem(KEY)) || 0;
		} catch {
			// Storage unavailable: offer it anyway.
		}
		if (Date.now() - last < SNOOZE_MS) {
			return;
		}
		ios = onIos();
		const timer = setTimeout(() => {
			ready = true;
		}, DELAY_MS);
		return () => clearTimeout(timer);
	});

	function snooze() {
		dismissed = true;
		try {
			localStorage.setItem(KEY, String(Date.now()));
		} catch {
			// Storage unavailable: it only comes back next visit.
		}
	}

	function install() {
		snooze();
		// On Android the dialog offers the app (APK) next to the web app.
		if (installPrompt.available && !offersAndroidApp()) {
			installPrompt.show();
			return;
		}
		installPrompt.openDialog();
	}
</script>

{#if visible}
  <aside
    aria-labelledby="install-popup-title"
    aria-describedby="install-popup-body"
    transition:fly={reduced({ y: 24, duration: 200 })}
    class="fixed inset-x-3 bottom-[calc(var(--tab-bar)+0.75rem)] z-40 flex items-start gap-3 rounded-2xl bg-popover p-4 text-popover-foreground shadow-lg ring-1 ring-foreground/10 md:inset-x-auto md:right-6 md:bottom-6 md:w-96"
  >
    <img src="/icon-192.png" alt="" class="size-12 shrink-0 rounded-xl" />
    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <p id="install-popup-title" class="font-medium">
        {m.shell_install_popup_title({ app: APP_NAME })}
      </p>
      <p id="install-popup-body" class="text-sm text-muted-foreground">
        {m.shell_install_popup_body()}
      </p>
      <div class="mt-2 flex gap-2">
        <Button size="sm" onclick={install}>{m.shell_install_popup_install()}</Button>
        <Button size="sm" variant="ghost" onclick={snooze}>{m.shell_install_popup_later()}</Button>
      </div>
    </div>
    <button
      type="button"
      onclick={snooze}
      aria-label={m.common_close()}
      class="-m-1 rounded-md p-1 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <XIcon class="size-4" />
    </button>
  </aside>
{/if}
