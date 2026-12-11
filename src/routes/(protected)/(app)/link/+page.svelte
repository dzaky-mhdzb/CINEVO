<script lang="ts">
	import AlertCircleIcon from "@lucide/svelte/icons/alert-circle";
	import CheckIcon from "@lucide/svelte/icons/check";
	import MonitorIcon from "@lucide/svelte/icons/monitor";
	import SmartphoneIcon from "@lucide/svelte/icons/smartphone";
	import TvIcon from "@lucide/svelte/icons/tv";
	import * as Alert from "#lib/components/ui/alert/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { Spinner } from "#lib/components/ui/spinner/index.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { approveDevice, denyDevice } from "#lib/device-link/link.remote.js";
	import { m } from "#lib/i18n/index.js";
	import { resolve } from "$app/paths";

	pageTitle.set(m.link_title());

	let { data } = $props();

	const issue = $derived(
		approveDevice.fields.issues()?.[0]?.message ??
			(data.code && !data.pending && !data.done
				? m.link_error_expired()
				: null),
	);
	const confirmTitle = $derived(
		data.pending?.device === "tv"
			? m.link_confirm_tv()
			: data.pending?.device === "computer"
				? m.link_confirm_computer()
				: m.link_confirm_other(),
	);
</script>

<div class="mx-auto flex w-full max-w-md flex-col gap-6 py-8">
	{#if data.done === "approved"}
		<div class="flex flex-col items-start gap-3">
			<span class="grid size-12 place-items-center rounded-full bg-muted">
				<CheckIcon class="size-6" />
			</span>
			<h1 class="text-2xl font-medium">{m.link_done_title()}</h1>
			<p class="text-muted-foreground">{m.link_done_description()}</p>
			<Button href={resolve("/(protected)/(app)")} variant="secondary" class="mt-2 h-11 rounded-lg"
				>{m.nav_home()}</Button
			>
		</div>
	{:else if !data.available}
		<Alert.Root variant="destructive">
			<AlertCircleIcon />
			<Alert.Description>{m.link_error_backend()}</Alert.Description>
		</Alert.Root>
	{:else if data.pending}
		<div class="flex flex-col gap-3">
			<span class="grid size-12 place-items-center rounded-full bg-muted">
				{#if data.pending.device === "tv"}
					<TvIcon class="size-6" />
				{:else if data.pending.device === "computer"}
					<MonitorIcon class="size-6" />
				{:else}
					<SmartphoneIcon class="size-6" />
				{/if}
			</span>
			<h1 class="text-2xl font-medium">{confirmTitle}</h1>
			<p class="text-muted-foreground">{m.link_confirm_description({ email: data.email })}</p>
			<p class="font-mono text-3xl font-medium tracking-[0.15em] tabular-nums">{data.pending.code}</p>
		</div>
		{#if issue}
			<Alert.Root variant="destructive">
				<AlertCircleIcon />
				<Alert.Description>{issue}</Alert.Description>
			</Alert.Root>
		{/if}
		<div class="flex flex-col gap-3 sm:flex-row">
			<form {...approveDevice} class="contents">
				<input {...approveDevice.fields.code.as("hidden", data.pending.code)} />
				<Button type="submit" class="h-11 rounded-lg sm:flex-1" disabled={approveDevice.pending > 0}>
					{#if approveDevice.pending > 0}
						<Spinner data-icon="inline-start" />
					{/if}
					{m.link_approve()}
				</Button>
			</form>
			<form {...denyDevice} class="contents">
				<input {...denyDevice.fields.code.as("hidden", data.pending.code)} />
				<Button type="submit" variant="secondary" class="h-11 rounded-lg sm:flex-1">{m.link_deny()}</Button>
			</form>
		</div>
	{:else}
		<div class="flex flex-col gap-2">
			<h1 class="text-2xl font-medium">{m.link_title()}</h1>
			<p class="text-muted-foreground">{m.link_description()}</p>
		</div>
		{#if data.done === "denied"}
			<Alert.Root>
				<Alert.Description>{m.link_denied()}</Alert.Description>
			</Alert.Root>
		{:else if issue}
			<Alert.Root variant="destructive">
				<AlertCircleIcon />
				<Alert.Description>{issue}</Alert.Description>
			</Alert.Root>
		{/if}
		<!-- A plain GET: the code lands in the URL, the same one the QR opens. -->
		<form method="GET" class="flex flex-col gap-4">
			<Field.Field>
				<Field.FieldLabel for="code">{m.link_code()}</Field.FieldLabel>
				<Input
					id="code"
					name="code"
					value={data.code}
					autocomplete="one-time-code"
					autocapitalize="characters"
					spellcheck={false}
					placeholder="ABCD-EFGH"
					class="h-12 font-mono text-lg tracking-[0.15em] uppercase"
					required
				/>
			</Field.Field>
			<Button type="submit" class="h-11 rounded-lg">{m.link_continue()}</Button>
		</form>
	{/if}
</div>
