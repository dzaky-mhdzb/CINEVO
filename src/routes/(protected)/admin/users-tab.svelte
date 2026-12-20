<script lang="ts">
	import BanIcon from "@lucide/svelte/icons/ban";
	import CalendarPlusIcon from "@lucide/svelte/icons/calendar-plus";
	import CircleCheckIcon from "@lucide/svelte/icons/circle-check";
	import HourglassIcon from "@lucide/svelte/icons/hourglass";
	import PencilIcon from "@lucide/svelte/icons/pencil";
	import SearchIcon from "@lucide/svelte/icons/search";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import UserPlusIcon from "@lucide/svelte/icons/user-plus";
	import UsersIcon from "@lucide/svelte/icons/users";
	import { toast } from "svelte-sonner";
	import IconChip from "#lib/admin/icon-chip.svelte";
	import type { ManagedUser } from "#lib/backend/handler.js";
	import { Badge } from "#lib/components/ui/badge/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { LOCAL_EMAIL_DOMAIN } from "#lib/core/brand.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import { refreshAll } from "$app/navigation";
	import BroadcastCard from "./broadcast-card.svelte";
	import {
		addDaysToAll,
		createManagedUser,
		deleteManagedUser,
		setTrialDays,
		setUserSuspended,
		updateManagedUser,
	} from "./users.remote.ts";

	let {
		users,
		trialDays,
		ready,
		smtpConfigured,
	}: {
		users: ManagedUser[];
		trialDays: number;
		ready: boolean;
		smtpConfigured: boolean;
	} = $props();

	const DAY_MS = 86_400_000;
	const EXTENSIONS = [7, 30, 90, 365] as const;
	type AccessMode = "unlimited" | "days" | "until";

	const date = $derived(
		new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }),
	);
	const dateTime = $derived(
		new Intl.DateTimeFormat(getLocale(), {
			dateStyle: "medium",
			timeStyle: "short",
		}),
	);

	let search = $state("");
	const shown = $derived.by(() => {
		const needle = search.trim().toLowerCase();
		return needle === ""
			? users
			: users.filter((user) => user.email.toLowerCase().includes(needle));
	});

	/** `name@cinevo.local` is what was typed as a bare username. */
	function displayName(email: string): string {
		const suffix = `@${LOCAL_EMAIL_DOMAIN}`;
		return email.endsWith(suffix) ? email.slice(0, -suffix.length) : email;
	}

	function daysLeft(expiresAt: number): number {
		return Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY_MS));
	}

	/** `yyyy-mm-dd` in local time, for a date input. */
	function dayValue(ms: number): string {
		const day = new Date(ms);
		const pad = (n: number) => String(n).padStart(2, "0");
		return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
	}

	/** The end of the picked local day, so "until the 9th" includes the 9th. */
	function endOfDay(value: string): number | null {
		const ms = new Date(`${value}T23:59:59`).getTime();
		return Number.isNaN(ms) ? null : ms;
	}

	function failure(cause: unknown): string {
		const body = (cause as { body?: { message?: unknown } } | null)?.body;
		return typeof body?.message === "string"
			? body.message
			: m.admin_users_failed();
	}

	// One dialog for both: `editing` null is "add".
	let dialogOpen = $state(false);
	let editing = $state<ManagedUser | null>(null);
	let login = $state("");
	let password = $state("");
	let mode = $state<AccessMode>("unlimited");
	let days = $state(30);
	let until = $state("");
	let saving = $state(false);
	let formError = $state<string | null>(null);

	function openAdd() {
		editing = null;
		login = "";
		password = "";
		mode = "days";
		days = trialDays > 0 ? trialDays : 30;
		until = dayValue(Date.now() + 30 * DAY_MS);
		formError = null;
		dialogOpen = true;
	}

	function openEdit(user: ManagedUser) {
		editing = user;
		login = displayName(user.email);
		password = "";
		mode = user.expiresAt === null ? "unlimited" : "until";
		days = 30;
		until = dayValue(user.expiresAt ?? Date.now() + 30 * DAY_MS);
		formError = null;
		dialogOpen = true;
	}

	/** Extends from the current end, or from today once it has passed. */
	function extend(count: number) {
		const current =
			mode === "until"
				? endOfDay(until)
				: mode === "days"
					? Date.now() + days * DAY_MS
					: null;
		const from = Math.max(Date.now(), current ?? Date.now());
		until = dayValue(from + count * DAY_MS);
		mode = "until";
	}

	function chosenExpiry(): number | null | undefined {
		if (mode === "unlimited") {
			return null;
		}
		if (mode === "days") {
			return Number.isInteger(days) && days > 0
				? Date.now() + days * DAY_MS
				: undefined;
		}
		return endOfDay(until) ?? undefined;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const expiresAt = chosenExpiry();
		if (expiresAt === undefined) {
			formError = m.admin_users_failed();
			return;
		}
		saving = true;
		formError = null;
		try {
			const target = editing;
			const outcome =
				target === null
					? await createManagedUser({ login, password, expiresAt })
					: await updateManagedUser({
							id: target.id,
							login: target.isAdmin ? undefined : login,
							password: password === "" ? undefined : password,
							expiresAt:
								target.isAdmin || expiresAt === target.expiresAt
									? undefined
									: expiresAt,
						});
			if (!outcome.ok) {
				formError = outcome.message;
				return;
			}
			dialogOpen = false;
			await refreshAll();
			toast.success(
				target === null ? m.admin_users_created() : m.admin_users_saved(),
			);
		} catch (cause) {
			formError = failure(cause);
		} finally {
			saving = false;
		}
	}

	async function toggleSuspended(user: ManagedUser) {
		try {
			await setUserSuspended({ id: user.id, suspended: !user.suspended });
			await refreshAll();
			const name = displayName(user.email);
			toast.success(
				user.suspended
					? m.admin_users_unsuspended_toast({ name })
					: m.admin_users_suspended_toast({ name }),
			);
		} catch (cause) {
			toast.error(failure(cause));
		}
	}

	let deleting = $state<ManagedUser | null>(null);
	let confirmOpen = $state(false);

	function askDelete(user: ManagedUser) {
		deleting = user;
		confirmOpen = true;
	}

	async function confirmDelete() {
		const user = deleting;
		if (user === null) {
			return;
		}
		confirmOpen = false;
		try {
			await deleteManagedUser({ id: user.id });
			await refreshAll();
			toast.success(
				m.admin_users_deleted_toast({ name: displayName(user.email) }),
			);
		} catch (cause) {
			toast.error(failure(cause));
		}
	}

	let trialInput = $state(0);
	$effect.pre(() => {
		trialInput = trialDays;
	});

	async function saveTrial(event: SubmitEvent) {
		event.preventDefault();
		try {
			await setTrialDays({ days: trialInput });
			await refreshAll();
			toast.success(m.admin_users_trial_saved());
		} catch (cause) {
			toast.error(failure(cause));
		}
	}

	// Who "add days to everyone" reaches: the server applies the same rule.
	const running = $derived(
		users.filter(
			(user) =>
				!(user.isAdmin || user.suspended) &&
				user.status === "active" &&
				user.expiresAt !== null,
		).length,
	);
	let bulkDays = $state(7);
	let bulkOpen = $state(false);
	let bulkSaving = $state(false);

	function openBulk(event: SubmitEvent) {
		event.preventDefault();
		if (running === 0) {
			toast.info(m.admin_users_bulk_none());
			return;
		}
		bulkOpen = true;
	}

	async function confirmBulk() {
		bulkSaving = true;
		try {
			const { count } = await addDaysToAll({ days: bulkDays });
			bulkOpen = false;
			await refreshAll();
			toast.success(m.admin_users_bulk_done({ count }));
		} catch (cause) {
			toast.error(failure(cause));
		} finally {
			bulkSaving = false;
		}
	}

	/** Signed up with no trial and hasn't redeemed a voucher yet. */
	function neverActive(user: ManagedUser): boolean {
		return (
			!user.isAdmin &&
			user.expiresAt !== null &&
			user.expiresAt <= user.createdAt
		);
	}

	const statusLabels = {
		active: m.admin_users_status_active,
		suspended: m.admin_users_status_suspended,
		expired: m.admin_users_status_expired,
	} as const;
</script>

<div class="flex flex-col gap-6">
  <Card.Root class="border border-foreground/10">
    <Card.Header class="flex flex-wrap items-start justify-between gap-4">
      <div class="flex flex-col gap-1.5">
        <Card.Title class="flex items-center gap-3"><IconChip icon={UsersIcon} />{m.admin_tab_users()}</Card.Title>
        <Card.Description>{m.admin_users_description()}</Card.Description>
      </div>
      <Button onclick={openAdd}>
        <UserPlusIcon class="size-4" aria-hidden="true" />
        {m.admin_users_add()}
      </Button>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      <div class="relative max-w-sm">
        <SearchIcon
          class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          bind:value={search}
          placeholder={m.admin_users_search()}
          aria-label={m.admin_users_search()}
          class="pl-9"
        />
      </div>

      {#if !ready}
        <p class="text-sm text-muted-foreground">{m.common_loading()}</p>
      {:else if shown.length === 0}
        <p class="text-sm text-muted-foreground">{m.admin_users_empty()}</p>
      {:else}
        <div class="-mx-6 overflow-x-auto px-6">
          <table class="w-full min-w-176 text-sm">
            <thead>
              <tr class="border-b border-foreground/10 text-left text-xs text-muted-foreground">
                <th class="py-2 pr-4 font-medium">{m.admin_users_col_user()}</th>
                <th class="py-2 pr-4 font-medium">{m.admin_users_col_status()}</th>
                <th class="py-2 pr-4 font-medium">{m.admin_users_col_access()}</th>
                <th class="py-2 pr-4 font-medium">{m.admin_users_col_last_sign_in()}</th>
                <th class="py-2"><span class="sr-only">{m.admin_users_edit()}</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-foreground/10">
              {#each shown as user (user.id)}
                {@const name = displayName(user.email)}
                <tr>
                  <td class="py-3 pr-4">
                    <span class="flex items-center gap-2">
                      <span class="truncate font-medium" title={user.email}>{name}</span>
                      {#if user.isAdmin}
                        <Badge variant="secondary">{m.admin_users_admin()}</Badge>
                      {/if}
                    </span>
                  </td>
                  <td class="py-3 pr-4">
                    <Badge
                      variant={user.status === "active" || (user.status === "expired" && neverActive(user))
                        ? "outline"
                        : "destructive"}
                    >
                      {#if user.status === "active"}
                        <CircleCheckIcon class="text-emerald-500" aria-hidden="true" />
                      {:else if user.status === "suspended"}
                        <BanIcon aria-hidden="true" />
                      {:else}
                        <HourglassIcon aria-hidden="true" />
                      {/if}
                      {user.status === "expired" && neverActive(user)
                        ? m.admin_users_status_new()
                        : statusLabels[user.status]()}
                    </Badge>
                  </td>
                  <td class="py-3 pr-4">
                    {#if user.isAdmin || user.expiresAt === null}
                      <span class="text-muted-foreground">{m.admin_users_no_limit()}</span>
                    {:else if user.expiresAt > Date.now()}
                      <span class="flex flex-col">
                        <span>{m.admin_users_days_left({ count: daysLeft(user.expiresAt) })}</span>
                        <span class="text-xs text-muted-foreground">
                          {m.admin_users_until({ date: date.format(user.expiresAt) })}
                        </span>
                      </span>
                    {:else if neverActive(user)}
                      <span class="text-muted-foreground">{m.admin_users_awaiting_voucher()}</span>
                    {:else}
                      <span class="text-destructive">
                        {m.admin_users_ended({ date: date.format(user.expiresAt) })}
                      </span>
                    {/if}
                  </td>
                  <td class="py-3 pr-4 text-muted-foreground">
                    {user.lastSignInAt === null
                      ? m.admin_users_never()
                      : dateTime.format(user.lastSignInAt)}
                  </td>
                  <td class="py-3">
                    <span class="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onclick={() => openEdit(user)}
                        aria-label={m.admin_users_edit_title({ name })}
                        title={m.admin_users_edit()}
                      >
                        <PencilIcon class="size-4" />
                      </Button>
                      {#if !user.isAdmin}
                        <Button
                          variant="ghost"
                          size="sm"
                          onclick={() => toggleSuspended(user)}
                        >
                          {user.suspended
                            ? m.admin_users_unsuspend()
                            : m.admin_users_suspend()}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onclick={() => askDelete(user)}
                          aria-label={m.admin_users_delete_confirm({ name })}
                          title={m.common_delete()}
                        >
                          <TrashIcon class="size-4 text-destructive" />
                        </Button>
                      {/if}
                    </span>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </Card.Content>
  </Card.Root>

  <Card.Root class="border border-foreground/10">
    <Card.Header>
      <Card.Title class="flex items-center gap-3"><IconChip icon={HourglassIcon} />{m.admin_users_trial()}</Card.Title>
      <Card.Description>{m.admin_users_trial_hint()}</Card.Description>
    </Card.Header>
    <Card.Content>
      <form onsubmit={saveTrial} class="flex max-w-xs items-end gap-2">
        <Field.Field>
          <Field.FieldLabel for="trial-days">{m.admin_users_days()}</Field.FieldLabel>
          <Input
            id="trial-days"
            type="number"
            min={0}
            max={3650}
            step={1}
            bind:value={trialInput}
            required
          />
        </Field.Field>
        <Button type="submit" variant="outline">{m.common_save()}</Button>
      </form>
    </Card.Content>
  </Card.Root>

  <Card.Root class="border border-foreground/10">
    <Card.Header>
      <Card.Title class="flex items-center gap-3"><IconChip icon={CalendarPlusIcon} />{m.admin_users_bulk_title()}</Card.Title>
      <Card.Description>{m.admin_users_bulk_hint()}</Card.Description>
    </Card.Header>
    <Card.Content>
      <form onsubmit={openBulk} class="flex max-w-xs items-end gap-2">
        <Field.Field>
          <Field.FieldLabel for="bulk-days">{m.admin_users_days()}</Field.FieldLabel>
          <Input id="bulk-days" type="number" min={1} max={3650} step={1} bind:value={bulkDays} required />
        </Field.Field>
        <Button type="submit" variant="outline">{m.admin_users_bulk_add()}</Button>
      </form>
    </Card.Content>
  </Card.Root>

  <BroadcastCard {users} {smtpConfigured} />
</div>

<Dialog.Root bind:open={bulkOpen}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{m.admin_users_bulk_confirm()}</Dialog.Title>
      <Dialog.Description>
        {m.admin_users_bulk_body({
          count: running,
          duration: m.admin_vouchers_day_count({ count: bulkDays }),
        })}
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer class="mt-4">
      <Button variant="outline" onclick={() => (bulkOpen = false)}>{m.common_cancel()}</Button>
      <Button onclick={confirmBulk} disabled={bulkSaving}>{m.admin_users_bulk_add()}</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={dialogOpen}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>
        {editing === null
          ? m.admin_users_add_title()
          : m.admin_users_edit_title({ name: displayName(editing.email) })}
      </Dialog.Title>
      {#if editing?.isAdmin}
        <Dialog.Description>{m.admin_users_admin_hint()}</Dialog.Description>
      {/if}
    </Dialog.Header>
    <form onsubmit={submit} class="flex flex-col gap-4">
      <Field.FieldGroup>
        {#if !editing?.isAdmin}
          <Field.Field>
            <Field.FieldLabel for="user-login">{m.admin_users_login()}</Field.FieldLabel>
            <Input
              id="user-login"
              bind:value={login}
              autocomplete="off"
              autocapitalize="none"
              spellcheck={false}
              required
            />
            <Field.FieldDescription>{m.admin_users_login_hint()}</Field.FieldDescription>
          </Field.Field>
        {/if}
        <Field.Field>
          <Field.FieldLabel for="user-password">
            {editing === null ? m.admin_users_password() : m.admin_users_new_password()}
          </Field.FieldLabel>
          <Input
            id="user-password"
            type="password"
            bind:value={password}
            autocomplete="new-password"
            minlength={8}
            required={editing === null}
          />
          <Field.FieldDescription>
            {editing === null ? m.auth_password_hint() : m.admin_users_new_password_hint()}
          </Field.FieldDescription>
        </Field.Field>

        {#if !editing?.isAdmin}
          <Field.Field>
            <Field.FieldLabel>{m.admin_users_access()}</Field.FieldLabel>
            <div class="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label={m.admin_users_access()}>
              {#each [["unlimited", m.admin_users_access_unlimited], ["days", m.admin_users_access_days], ["until", m.admin_users_access_until]] as const as [value, label] (value)}
                <button
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  onclick={() => (mode = value)}
                  class="rounded-md px-2 py-1.5 text-xs font-medium transition-colors {mode === value
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'}"
                >
                  {label()}
                </button>
              {/each}
            </div>
            {#if mode === "days"}
              <Input
                type="number"
                min={1}
                max={36500}
                step={1}
                bind:value={days}
                aria-label={m.admin_users_days()}
                required
              />
            {:else if mode === "until"}
              <Input
                type="date"
                bind:value={until}
                aria-label={m.admin_users_access_until()}
                required
              />
            {/if}
            <div class="flex flex-wrap gap-2">
              {#each EXTENSIONS as count (count)}
                <Button type="button" variant="outline" size="sm" onclick={() => extend(count)}>
                  {m.admin_users_extend_by({ count })}
                </Button>
              {/each}
            </div>
          </Field.Field>
        {/if}

        {#if formError}
          <Field.FieldError>{formError}</Field.FieldError>
        {/if}
      </Field.FieldGroup>

      <Dialog.Footer>
        <Button type="button" variant="outline" onclick={() => (dialogOpen = false)}>
          {m.common_cancel()}
        </Button>
        <Button type="submit" disabled={saving}>
          {editing === null ? m.admin_users_create() : m.common_save()}
        </Button>
      </Dialog.Footer>
    </form>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={confirmOpen}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>
        {m.admin_users_delete_confirm({ name: deleting ? displayName(deleting.email) : "" })}
      </Dialog.Title>
    </Dialog.Header>
    <Dialog.Footer class="mt-4">
      <Button variant="outline" onclick={() => (confirmOpen = false)}>{m.common_cancel()}</Button>
      <Button variant="destructive" onclick={confirmDelete}>{m.common_delete()}</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
