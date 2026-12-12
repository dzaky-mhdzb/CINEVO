<script lang="ts">
	import { Button } from "#lib/components/ui/button/index.js";
	import { m } from "#lib/i18n/index.js";
	import { resolve } from "$app/paths";

	let {
		redirectTo,
		inApp = false,
	}: {
		redirectTo: string;
		/** The Android app: Google signs in in the phone's browser, which hands it back. */
		inApp?: boolean;
	} = $props();

	const href = $derived(
		redirectTo === "/"
			? resolve("auth/google")
			: `${resolve("auth/google")}?redirectTo=${encodeURIComponent(redirectTo)}`,
	);

	let opening = $state(false);
	let failed = $state(false);

	async function openInBrowser() {
		opening = true;
		failed = false;
		const response = await fetch(resolve("auth/google/app/start"), {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ redirectTo }),
			cache: "no-store",
		}).catch(() => null);
		const body = response?.ok
			? ((await response.json().catch(() => null)) as { path?: string } | null)
			: null;
		opening = false;
		if (!(body?.path && window.CinevoAndroid?.openInBrowser)) {
			failed = true;
			return;
		}
		window.CinevoAndroid.openInBrowser(
			new URL(body.path, location.origin).href,
		);
	}
</script>

{#snippet googleLogo()}
	<svg data-icon="inline-start" viewBox="0 0 48 48" aria-hidden="true" class="size-4">
		<path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
		<path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
		<path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
		<path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
	</svg>
{/snippet}

{#if inApp}
	<Button
		variant="outline"
		class="h-11 w-full rounded-lg text-sm"
		disabled={opening}
		onclick={openInBrowser}
	>
		{@render googleLogo()}
		{m.auth_continue_with_google()}
	</Button>
	<p class="text-xs text-muted-foreground" aria-live="polite">
		{failed ? m.auth_google_app_failed() : m.auth_google_app_note()}
	</p>
{:else}
	<!-- An endpoint that leaves for Google: a full page load, not the client router. -->
	<Button
		variant="outline"
		class="h-11 w-full rounded-lg text-sm"
		{href}
		data-sveltekit-reload
	>
		{@render googleLogo()}
		{m.auth_continue_with_google()}
	</Button>
{/if}
<div class="flex items-center gap-3 text-xs text-muted-foreground" role="presentation">
	<span class="h-px flex-1 bg-border"></span>
	{m.auth_or()}
	<span class="h-px flex-1 bg-border"></span>
</div>
