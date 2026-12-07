<script lang="ts">
	import AlertCircleIcon from "@lucide/svelte/icons/alert-circle";
	import EyeIcon from "@lucide/svelte/icons/eye";
	import EyeOffIcon from "@lucide/svelte/icons/eye-off";
	import ShieldCheckIcon from "@lucide/svelte/icons/shield-check";
	import * as Alert from "#lib/components/ui/alert/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { Spinner } from "#lib/components/ui/spinner/index.js";
	import { APP_NAME } from "#lib/core/brand.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { adminSignIn } from "../../auth/auth.remote.ts";

	let { data } = $props();

	pageTitle.set(m.admin_login_title());

	let showPassword = $state(false);

	const formIssue = $derived(adminSignIn.fields.issues()?.[0]?.message);
	const emailIssue = $derived(adminSignIn.fields.email.issues()?.[0]?.message);
	const passwordIssue = $derived(
		adminSignIn.fields.password.issues()?.[0]?.message,
	);
	const problem = $derived(
		formIssue ?? (data.denied ? m.admin_login_not_admin() : undefined),
	);
</script>

<main id="main" class="grid min-h-dvh place-items-center p-4">
  <div class="flex w-full max-w-sm flex-col items-center gap-6">
    <div class="flex flex-col items-center gap-2">
      <img alt={APP_NAME} src="/logo-text-dark.webp" width={142} height={36} class="dark:hidden" />
      <img alt={APP_NAME} src="/logo-text.webp" width={142} height={36} class="hidden dark:block" />
      <span class="flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        <ShieldCheckIcon class="size-3.5" aria-hidden="true" />
        {m.admin_dashboard_label()}
      </span>
    </div>

    <Card.Root class="w-full">
      <Card.Header>
        <Card.Title class="text-2xl">{m.admin_login_title()}</Card.Title>
        <Card.Description>{m.admin_login_description()}</Card.Description>
      </Card.Header>
      <Card.Content>
        <form {...adminSignIn}>
          <Field.FieldGroup>
            {#if problem}
              <Alert.Root variant="destructive">
                <AlertCircleIcon />
                <Alert.Description>{problem}</Alert.Description>
              </Alert.Root>
            {/if}

            <Field.Field data-invalid={emailIssue ? true : undefined}>
              <Field.FieldLabel for="admin-email">{m.auth_email_or_username()}</Field.FieldLabel>
              <Input
                id="admin-email"
                {...adminSignIn.fields.email.as("text")}
                autocomplete="username"
                autocapitalize="none"
                spellcheck={false}
              />
              {#if emailIssue}
                <Field.FieldError>{emailIssue}</Field.FieldError>
              {/if}
            </Field.Field>

            <Field.Field data-invalid={passwordIssue ? true : undefined}>
              <Field.FieldLabel for="admin-password">{m.auth_password()}</Field.FieldLabel>
              <div class="relative">
                <Input
                  id="admin-password"
                  {...adminSignIn.fields.password.as(showPassword ? "text" : "password")}
                  autocomplete="current-password"
                  class="pr-10"
                />
                <button
                  type="button"
                  aria-label={showPassword ? m.auth_hide_password() : m.auth_show_password()}
                  onclick={() => (showPassword = !showPassword)}
                  class="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {#if showPassword}
                    <EyeOffIcon class="size-4" aria-hidden="true" />
                  {:else}
                    <EyeIcon class="size-4" aria-hidden="true" />
                  {/if}
                </button>
              </div>
              {#if passwordIssue}
                <Field.FieldError>{passwordIssue}</Field.FieldError>
              {/if}
            </Field.Field>

            <Button type="submit" class="w-full" disabled={adminSignIn.pending > 0}>
              {#if adminSignIn.pending > 0}
                <Spinner />
              {/if}
              {m.auth_sign_in()}
            </Button>
          </Field.FieldGroup>
        </form>
      </Card.Content>
    </Card.Root>

    {#if data.signedInElsewhere}
      <p class="text-center text-xs text-muted-foreground">
        {m.admin_signed_in_as({ name: data.signedInElsewhere })}
      </p>
    {/if}
  </div>
</main>
