<script lang="ts">
	import AlertCircleIcon from "@lucide/svelte/icons/alert-circle";
	import EyeIcon from "@lucide/svelte/icons/eye";
	import EyeOffIcon from "@lucide/svelte/icons/eye-off";
	import QrCodeIcon from "@lucide/svelte/icons/qr-code";
	import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
	import * as Alert from "#lib/components/ui/alert/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { Spinner } from "#lib/components/ui/spinner/index.js";
	import { m } from "#lib/i18n/index.js";
	import { NUVIO_WEBSITE_URL } from "#lib/nuvio/index.js";
	import { tvMode } from "#lib/tv/tv-mode.svelte.js";
	import { goto } from "$app/navigation";
	import { resolve } from "$app/paths";
	import { page } from "$app/state";
	import { signIn } from "../auth.remote.ts";
	import { hostOf, targetOf } from "../backend-target.ts";
	import GoogleButton from "../google-button.svelte";
	import { googleErrorMessage } from "../google-error.ts";

	let { data } = $props();

	let showPassword = $state(false);

	const redirectTo = $derived(page.url.searchParams.get("redirectTo") ?? "/");
	const justRegistered = $derived(
		page.url.searchParams.get("registered") === "1",
	);
	const target = $derived(
		targetOf(signIn.fields.backendUrl.value(), data.defaultTarget, {
			officialUrl: data.officialBackendUrl,
			customAllowed: data.customBackendsAllowed,
		}),
	);
	const formIssue = $derived(
		signIn.fields.issues()?.[0]?.message ??
			googleErrorMessage(page.url.searchParams.get("google_error")),
	);
	const emailIssue = $derived(signIn.fields.email.issues()?.[0]?.message);
	const passwordIssue = $derived(signIn.fields.password.issues()?.[0]?.message);
	const qrHref = $derived(
		redirectTo === "/"
			? resolve("auth/qr")
			: `${resolve("auth/qr")}?redirectTo=${encodeURIComponent(redirectTo)}`,
	);
	const offerQr = $derived(data.qrSignIn && target.kind === "server");

	// A remote is no keyboard: a TV starts on the QR code, and comes back here
	// only by asking for the password form (`?password=1`).
	$effect(() => {
		if (
			tvMode.active &&
			data.qrSignIn &&
			!page.url.searchParams.has("password")
		) {
			goto(qrHref, { replaceState: true });
		}
	});

	const signUpHref = $derived(
		redirectTo === "/"
			? resolve("auth/sign-up")
			: `${resolve("auth/sign-up")}?redirectTo=${encodeURIComponent(redirectTo)}`,
	);
</script>

<Card.Root
	class="md:gap-8 md:bg-transparent md:py-0 md:shadow-none md:ring-0 md:inset-shadow-none md:backdrop-blur-none md:*:px-0"
>
	<Card.Header>
		<Card.Title class="md:text-3xl md:font-semibold md:tracking-tight">{m.auth_sign_in()}</Card.Title>
		<Card.Description
			>{m.auth_sign_in_description()}</Card.Description
		>
	</Card.Header>
	<Card.Content class="flex flex-col gap-6">
		{#if offerQr || (data.googleSignIn && target.kind === "server")}
			<div class="flex flex-col gap-3">
				{#if offerQr}
					<!-- No preload: every load of the QR page hands out a new code. -->
					<Button
						variant="outline"
						class="h-11 w-full rounded-lg text-sm"
						href={qrHref}
						data-sveltekit-preload-data={false}
					>
						<QrCodeIcon data-icon="inline-start" />
						{m.auth_qr_sign_in()}
					</Button>
				{/if}
				{#if data.googleSignIn && target.kind === "server"}
					<GoogleButton {redirectTo} inApp={data.googleInApp} />
				{:else}
					<div class="flex items-center gap-3 text-xs text-muted-foreground" role="presentation">
						<span class="h-px flex-1 bg-border"></span>
						{m.auth_or()}
						<span class="h-px flex-1 bg-border"></span>
					</div>
				{/if}
			</div>
		{/if}
		<form {...signIn}>
			<Field.FieldGroup>
				{#if justRegistered}
					<Alert.Root>
						<Alert.Description
							>{m.auth_registered()}</Alert.Description
						>
					</Alert.Root>
				{/if}
				{#if formIssue}
					<Alert.Root variant="destructive">
						<AlertCircleIcon />
						<Alert.Description>{formIssue}</Alert.Description>
					</Alert.Root>
				{/if}

				<Field.Field data-invalid={emailIssue ? true : undefined}>
					<Field.FieldLabel for="email">{m.auth_email_or_username()}</Field.FieldLabel>
					<!-- Text, not email: a bare username is accepted too (#lib/core/brand.ts). -->
					<Input
						id="email"
						{...signIn.fields.email.as('text')}
						autocomplete="username"
						autocapitalize="none"
						spellcheck={false}
						placeholder="you@example.com"
					/>
					{#if emailIssue}
						<Field.FieldError>{emailIssue}</Field.FieldError>
					{/if}
				</Field.Field>

				<Field.Field data-invalid={passwordIssue ? true : undefined}>
					<div class="flex items-center justify-between">
						<Field.FieldLabel for="password">{m.auth_password()}</Field.FieldLabel>
						{#if target.kind === "nuvio"}
						<a
							href={`${NUVIO_WEBSITE_URL}/account/reset-password?next=%2Faccount`}
							target="_blank"
							rel="noopener noreferrer"
							class="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
						>
							{m.auth_forgot_password()}
						</a>
						{:else if target.kind === "server"}
						<a
							href={resolve("auth/forgot-password")}
							class="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
						>
							{m.auth_forgot_password()}
						</a>
						{/if}
					</div>
					<div class="relative">
						<Input
							id="password"
							{...signIn.fields.password.as(showPassword ? 'text' : 'password')}
							autocomplete="current-password"
							class="pr-10"
						/>
						<button
							type="button"
							aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}
							onclick={() => (showPassword = !showPassword)}
							class="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
						>
							{#if showPassword}<EyeOffIcon class="size-4" />{:else}<EyeIcon class="size-4" />{/if}
						</button>
					</div>
					{#if passwordIssue}
						<Field.FieldError>{passwordIssue}</Field.FieldError>
					{/if}
				</Field.Field>

				<input {...signIn.fields.redirectTo.as('hidden', redirectTo)}>


				<Field.Field>
					<Button type="submit" class="h-11 rounded-lg text-sm" disabled={signIn.pending > 0}>
						{#if signIn.pending > 0}
							<Spinner data-icon="inline-start" />
						{/if}
						{m.auth_sign_in()}
					</Button>
				</Field.Field>
			</Field.FieldGroup>
		</form>
	</Card.Content>
	<Card.Footer class="flex-col gap-3 text-center md:items-start md:text-left">
		<p class="flex items-start gap-2 text-left text-xs text-muted-foreground">
			<ShieldCheckIcon class="mt-px size-3.5 shrink-0" />
			{#if target.kind === "nuvio"}
				{m.auth_credentials_note()}
			{:else if target.kind === "server"}
				{m.auth_credentials_note_server()}
			{:else}
				{m.auth_credentials_note_backend({ host: hostOf(target) })}
			{/if}
		</p>
		<p class="text-sm text-muted-foreground">
			{m.auth_new_to_nuvio()}
			<a class="underline underline-offset-4" href={signUpHref}
				>{m.auth_create_an_account()}</a
			>
		</p>
	</Card.Footer>
</Card.Root>
