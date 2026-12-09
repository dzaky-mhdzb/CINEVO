<script lang="ts">
	import ExternalLinkIcon from "@lucide/svelte/icons/external-link";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { Spinner } from "#lib/components/ui/spinner/index.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import { NUVIO_WEBSITE_URL } from "#lib/nuvio/index.js";
	import { signOut } from "../../../../auth/auth.remote.ts";
	import { changePassword, deleteAccount } from "./account.remote.ts";

	let { data } = $props();

	pageTitle.set(m.account_tab_overview());

	const google = $derived(data.signInMethod === "google");

	let deleting = $state(false);
	const deleteIssue = $derived(deleteAccount.fields.issues()?.[0]?.message);
	const passwordIssue = $derived(
		deleteAccount.fields._password.issues()?.[0]?.message,
	);
	const emailIssue = $derived(
		deleteAccount.fields._email.issues()?.[0]?.message,
	);

	const changeIssue = $derived(changePassword.fields.issues()?.[0]?.message);
	const currentIssue = $derived(
		changePassword.fields._current.issues()?.[0]?.message,
	);
	const newIssue = $derived(
		changePassword.fields._password.issues()?.[0]?.message,
	);

	const memberSince = $derived(
		data.user?.created_at
			? new Date(data.user.created_at).toLocaleDateString(getLocale(), {
					day: "numeric",
					month: "long",
					year: "numeric",
				})
			: null,
	);
</script>

<Card.Root class="border border-foreground/10">
	<Card.Header>
		<Card.Title>{m.account_signin_title()}</Card.Title>
		<Card.Description>
			{google ? m.account_signin_google() : m.account_signin_description()}
		</Card.Description>
	</Card.Header>
	<Card.Content class="flex flex-col gap-4">
		<div class="grid gap-4 sm:grid-cols-2">
			<div>
				<p class="text-xs text-muted-foreground">{m.common_email()}</p>
				<p class="mt-1 truncate">{data.user?.email ?? m.account_unknown()}</p>
			</div>
			{#if memberSince}
				<div>
					<p class="text-xs text-muted-foreground">{m.account_member_since()}</p>
					<p class="mt-1">{memberSince}</p>
				</div>
			{/if}
		</div>
		<div class="flex flex-wrap gap-2">
			{#if !data.builtInAccount}
				<Button
					variant="outline"
					href={`${NUVIO_WEBSITE_URL}/account`}
					target="_blank"
					rel="noopener noreferrer"
				>
					<ExternalLinkIcon data-icon="inline-start" /> {m.account_change_password()}
				</Button>
			{/if}
			<form {...signOut.for("account-overview")}>
				<Button type="submit" variant="outline">{m.common_sign_out()}</Button>
			</form>
		</div>
	</Card.Content>
</Card.Root>

{#if data.signInMethod === "password"}
	<Card.Root class="mt-6 border border-foreground/10">
		<Card.Header>
			<Card.Title>{m.account_change_password()}</Card.Title>
			<Card.Description>{m.account_password_description()}</Card.Description>
		</Card.Header>
		<Card.Content>
			<form {...changePassword} class="flex flex-col gap-4 sm:max-w-sm">
				<!-- The account's email, for password managers saving the new password. -->
				<input
					type="email"
					autocomplete="username"
					value={data.user?.email ?? ""}
					class="hidden"
					readonly
					aria-hidden="true"
					tabindex="-1"
				/>
				{#if changePassword.result?.changed}
					<p class="text-sm" role="status">{m.account_password_changed()}</p>
				{/if}
				{#if changeIssue}
					<p class="text-sm text-destructive" role="alert">{changeIssue}</p>
				{/if}
				<Field.Field data-invalid={currentIssue ? true : undefined}>
					<Field.FieldLabel for="current-password">{m.account_password_current()}</Field.FieldLabel>
					<Input
						id="current-password"
						{...changePassword.fields._current.as("password")}
						autocomplete="current-password"
					/>
					{#if currentIssue}
						<Field.FieldError>{currentIssue}</Field.FieldError>
					{/if}
				</Field.Field>
				<Field.Field data-invalid={newIssue ? true : undefined}>
					<Field.FieldLabel for="new-password">{m.auth_new_password()}</Field.FieldLabel>
					<Input
						id="new-password"
						{...changePassword.fields._password.as("password")}
						autocomplete="new-password"
					/>
					{#if newIssue}
						<Field.FieldError>{newIssue}</Field.FieldError>
					{:else}
						<Field.FieldDescription>{m.auth_password_hint()}</Field.FieldDescription>
					{/if}
				</Field.Field>
				<div>
					<Button type="submit" disabled={changePassword.pending > 0}>
						{#if changePassword.pending > 0}
							<Spinner data-icon="inline-start" />
						{/if}
						{m.account_change_password()}
					</Button>
				</div>
			</form>
		</Card.Content>
	</Card.Root>
{/if}

{#if data.builtInAccount}
	<Card.Root class="mt-6 border border-destructive/30">
		<Card.Header>
			<Card.Title>{m.account_delete_title()}</Card.Title>
			<Card.Description>{m.account_delete_description()}</Card.Description>
		</Card.Header>
		<Card.Content>
			<Button variant="destructive" onclick={() => (deleting = true)}>
				{m.account_delete_submit()}
			</Button>
		</Card.Content>
	</Card.Root>

	<Dialog.Root bind:open={deleting}>
		<Dialog.Content>
			<form {...deleteAccount} class="flex flex-col gap-4">
				<Dialog.Header>
					<Dialog.Title>{m.account_delete_confirm()}</Dialog.Title>
					<Dialog.Description>
						{google
							? m.account_delete_confirm_description_google()
							: m.account_delete_confirm_description()}
					</Dialog.Description>
				</Dialog.Header>
				{#if google}
					<Field.Field data-invalid={emailIssue ? true : undefined}>
						<Field.FieldLabel for="delete-email">{m.common_email()}</Field.FieldLabel>
						<Input
							id="delete-email"
							{...deleteAccount.fields._email.as("email")}
							autocomplete="off"
							placeholder={data.user?.email ?? ""}
						/>
						{#if emailIssue}
							<Field.FieldError>{emailIssue}</Field.FieldError>
						{/if}
					</Field.Field>
				{:else}
					<Field.Field data-invalid={passwordIssue ? true : undefined}>
						<Field.FieldLabel for="delete-password">{m.auth_password()}</Field.FieldLabel>
						<Input
							id="delete-password"
							{...deleteAccount.fields._password.as("password")}
							autocomplete="current-password"
						/>
						{#if passwordIssue}
							<Field.FieldError>{passwordIssue}</Field.FieldError>
						{/if}
					</Field.Field>
				{/if}
				{#if deleteIssue}
					<p class="text-sm text-destructive" role="alert">{deleteIssue}</p>
				{/if}
				<Dialog.Footer>
					<Button type="button" variant="outline" onclick={() => (deleting = false)}>
						{m.common_cancel()}
					</Button>
					<Button type="submit" variant="destructive" disabled={deleteAccount.pending > 0}>
						{#if deleteAccount.pending > 0}
							<Spinner data-icon="inline-start" />
						{/if}
						{m.account_delete_submit()}
					</Button>
				</Dialog.Footer>
			</form>
		</Dialog.Content>
	</Dialog.Root>
{/if}
