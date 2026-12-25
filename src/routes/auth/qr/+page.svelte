<script lang="ts">
	import CheckIcon from "@lucide/svelte/icons/check";
	import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
	import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import { Spinner } from "#lib/components/ui/spinner/index.js";
	import { insideAndroidApp } from "#lib/core/android-app.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { safeRedirectPath } from "#lib/core/url.js";
	import type { DeviceLinkStatus } from "#lib/device-link/qr.js";
	import { m } from "#lib/i18n/index.js";
	import { tvMode } from "#lib/tv/tv-mode.svelte.js";
	import { invalidateAll } from "$app/navigation";
	import { resolve } from "$app/paths";
	import { page } from "$app/state";

	pageTitle.set(m.auth_qr_title());

	let { data } = $props();

	const POLL_MS = 2000;

	// Keyed by code: "New code" loads another, which starts out pending.
	let status = $state<{ code: string; state: DeviceLinkStatus } | null>(null);
	const linkState = $derived(
		status?.code === data.code ? status.state : "pending",
	);
	// Set once mounted: the countdown is the browser's clock, not the server's.
	let now = $state<number | null>(null);
	const remaining = $derived(
		now === null ? null : Math.max(0, data.expiresAt - now),
	);
	const expired = $derived(linkState === "expired" || remaining === 0);
	const settled = $derived(expired || linkState !== "pending");

	const redirectTo = $derived(
		safeRedirectPath(
			page.url.searchParams.get("redirectTo"),
			resolve("/(protected)/(app)"),
		),
	);
	const passwordHref = $derived(
		`${resolve("auth/sign-in")}?password=1&redirectTo=${encodeURIComponent(redirectTo)}`,
	);

	// The Android app on a phone: Google won't sign in inside it, but the
	// phone's browser may already be signed in, and can approve this code.
	let viaBrowser = $state(false);
	$effect(() => {
		viaBrowser =
			insideAndroidApp() &&
			!tvMode.active &&
			typeof window.CinevoAndroid?.openInBrowser === "function";
	});

	function approveInBrowser() {
		const link = new URL(resolve("link"), page.url.origin);
		link.searchParams.set("code", data.code);
		window.CinevoAndroid?.openInBrowser?.(link.href);
	}

	function clock(ms: number): string {
		const seconds = Math.ceil(ms / 1000);
		return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
	}

	$effect(() => {
		now = Date.now();
		const tick = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(tick);
	});

	// Asks the server how the code is doing; the answer that says approved
	// carries the session cookie, so a full load opens the app signed in. One
	// request at a time: the approval is handed out once, so a second request
	// overlapping it would answer "expired" and could land after it.
	$effect(() => {
		const code = data.code;
		if (settled) {
			return;
		}
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const poll = async () => {
			const response = await fetch(resolve("auth/qr/status"), {
				cache: "no-store",
			}).catch(() => null);
			const next = response?.ok
				? ((await response.json().catch(() => null)) as {
						state: DeviceLinkStatus;
					} | null)
				: null;
			if (stopped) {
				return;
			}
			if (next?.state === "approved") {
				stopped = true;
				status = { code, state: "approved" };
				location.assign(redirectTo);
				return;
			}
			if (next && next.state !== "pending") {
				status = { code, state: next.state };
				return;
			}
			timer = setTimeout(poll, POLL_MS);
		};
		timer = setTimeout(poll, POLL_MS);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});
</script>

<Card.Root
	class="md:gap-8 md:bg-transparent md:py-0 md:shadow-none md:ring-0 md:inset-shadow-none md:backdrop-blur-none md:*:px-0"
>
	<Card.Header>
		<Card.Title class="md:text-3xl md:font-semibold md:tracking-tight">{m.auth_qr_title()}</Card.Title>
		<Card.Description>{m.auth_qr_description()}</Card.Description>
	</Card.Header>
	<Card.Content class="flex flex-col gap-6">
		<!-- White with its own quiet zone: a camera reads it on any theme. Stacked
		     over the steps: the sign-in column is narrow, and narrower still at a
		     TV's scale. -->
		<div class="relative shrink-0 self-start rounded-2xl bg-white p-3">
			<svg
				viewBox={`0 0 ${data.qr.size} ${data.qr.size}`}
				class="block size-44"
				shape-rendering="crispEdges"
				role="img"
				aria-label={m.auth_qr_step_scan()}
			>
				<path d={data.qr.d} fill="#000" />
			</svg>
			{#if settled}
				<div class="absolute inset-0 grid place-items-center rounded-2xl bg-background/90">
					{#if linkState === "approved"}
						<CheckIcon class="size-12 text-foreground" />
					{:else}
						<Button variant="secondary" class="h-11 rounded-lg" onclick={() => invalidateAll()}>
							<RefreshCwIcon data-icon="inline-start" />
							{m.auth_qr_new_code()}
						</Button>
					{/if}
				</div>
			{/if}
		</div>

		<div class="flex min-w-0 flex-col gap-6">
			<ol class="flex flex-col gap-3 text-sm">
				<li class="flex items-start gap-3">
					<span class="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium tabular-nums">1</span>
					<span class="pt-0.5">{m.auth_qr_step_scan()}</span>
				</li>
				<li class="flex items-start gap-3">
					<span class="grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium tabular-nums">2</span>
					<span class="pt-0.5">{m.auth_qr_step_approve()}</span>
				</li>
			</ol>
			{#if data.googleConfigured}
				<p class="text-sm text-muted-foreground">{m.auth_qr_google_hint()}</p>
			{/if}

			<div class="flex flex-col gap-2">
				<p class="text-sm text-muted-foreground">{m.auth_qr_manual({ url: data.linkAddress })}</p>
				<p class="font-mono text-3xl font-medium tracking-[0.15em] tabular-nums">{data.code}</p>
			</div>

			{#if viaBrowser && !settled}
				<Button variant="secondary" class="h-11 rounded-lg" onclick={approveInBrowser}>
					<ExternalLinkIcon data-icon="inline-start" />
					{m.auth_qr_approve_in_browser()}
				</Button>
			{/if}

			<p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground" aria-live="polite">
				{#if linkState === "approved"}
					<CheckIcon class="size-4" />{m.auth_qr_signed_in()}
				{:else if linkState === "refused"}
					{m.auth_qr_refused()}
				{:else if expired}
					{m.auth_qr_expired()}
				{:else}
					<Spinner class="size-4" />{m.auth_qr_waiting()}
					{#if remaining !== null}
						<span class="whitespace-nowrap tabular-nums">· {m.auth_qr_expires({ time: clock(remaining) })}</span>
					{/if}
				{/if}
			</p>
		</div>
	</Card.Content>
	<Card.Footer class="md:items-start">
		<a
			href={passwordHref}
			class="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
		>
			{m.auth_qr_use_password()}
		</a>
	</Card.Footer>
</Card.Root>
