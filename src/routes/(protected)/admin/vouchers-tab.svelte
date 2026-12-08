<script lang="ts">
	import CheckIcon from "@lucide/svelte/icons/check";
	import CopyIcon from "@lucide/svelte/icons/copy";
	import TicketIcon from "@lucide/svelte/icons/ticket";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import { toast } from "svelte-sonner";
	import IconChip from "#lib/admin/icon-chip.svelte";
	import type { Voucher } from "#lib/backend/vouchers.js";
	import { Badge } from "#lib/components/ui/badge/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { LOCAL_EMAIL_DOMAIN } from "#lib/core/brand.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import { MAX_DISCOUNT_PERCENT } from "#lib/payments/packages.js";
	import { refreshAll } from "$app/navigation";
	import { deleteVoucher, generateVouchers } from "./vouchers.remote.ts";

	let { vouchers, ready }: { vouchers: Voucher[]; ready: boolean } = $props();

	type Filter = "all" | "unused" | "used";
	const filters: [Filter, () => string][] = [
		["all", m.admin_vouchers_filter_all],
		["unused", m.admin_vouchers_filter_unused],
		["used", m.admin_vouchers_filter_used],
	];

	const dateTime = $derived(
		new Intl.DateTimeFormat(getLocale(), {
			dateStyle: "medium",
			timeStyle: "short",
		}),
	);

	function displayName(email: string): string {
		const suffix = `@${LOCAL_EMAIL_DOMAIN}`;
		return email.endsWith(suffix) ? email.slice(0, -suffix.length) : email;
	}

	function failure(cause: unknown): string {
		const body = (cause as { body?: { message?: unknown } } | null)?.body;
		return typeof body?.message === "string"
			? body.message
			: m.admin_users_failed();
	}

	let count = $state(5);
	/** What the batch is worth: days of access, or a percent off a package. */
	let kind = $state<"days" | "discount">("days");
	let days = $state(30);
	let percent = $state(20);
	let note = $state("");
	let generating = $state(false);
	/** The batch just made, kept on screen to copy until the next one. */
	let fresh = $state<string[]>([]);

	async function generate(event: SubmitEvent) {
		event.preventDefault();
		generating = true;
		try {
			fresh = await generateVouchers({
				count,
				grant:
					kind === "days"
						? { kind, days: Number(days) }
						: { kind, percent: Number(percent) },
				note,
			});
			note = "";
			await refreshAll();
			toast.success(m.admin_vouchers_generated({ count: fresh.length }));
		} catch (cause) {
			toast.error(failure(cause));
		} finally {
			generating = false;
		}
	}

	let copied = $state<string | null>(null);
	let copiedTimer: ReturnType<typeof setTimeout> | undefined;

	async function copy(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = key;
			clearTimeout(copiedTimer);
			copiedTimer = setTimeout(() => {
				copied = null;
			}, 1500);
		} catch {
			toast.error(m.admin_users_failed());
		}
	}

	async function remove(code: string) {
		try {
			await deleteVoucher({ code });
			fresh = fresh.filter((entry) => entry !== code);
			await refreshAll();
			toast.success(m.admin_vouchers_deleted());
		} catch (cause) {
			toast.error(failure(cause));
		}
	}

	let filter = $state<Filter>("all");
	const shown = $derived(
		vouchers.filter((voucher) =>
			filter === "all"
				? true
				: filter === "used"
					? voucher.redeemedAt !== null
					: voucher.redeemedAt === null,
		),
	);
</script>

<div class="flex flex-col gap-6">
  <Card.Root class="border border-foreground/10">
    <Card.Header>
      <Card.Title class="flex items-center gap-3"><IconChip icon={TicketIcon} />{m.admin_tab_vouchers()}</Card.Title>
      <Card.Description>{m.admin_vouchers_description()}</Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-6">
      <form onsubmit={generate} class="grid grid-cols-2 gap-4 sm:grid-cols-[7rem_8rem_1fr_auto] sm:items-end">
        <div class="col-span-2 flex w-fit gap-1 rounded-lg bg-muted p-1 sm:col-span-4" role="radiogroup" aria-label={m.admin_vouchers_kind()}>
          {#each [["days", m.admin_vouchers_kind_days], ["discount", m.admin_vouchers_kind_discount]] as const as [value, label] (value)}
            <button
              type="button"
              role="radio"
              aria-checked={kind === value}
              onclick={() => (kind = value)}
              class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors {kind === value
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'}"
            >
              {label()}
            </button>
          {/each}
        </div>
        <Field.Field>
          <Field.FieldLabel for="voucher-count">{m.admin_vouchers_count()}</Field.FieldLabel>
          <Input id="voucher-count" type="number" min={1} max={100} step={1} bind:value={count} required />
        </Field.Field>
        {#if kind === "days"}
          <Field.Field>
            <Field.FieldLabel for="voucher-days">{m.admin_vouchers_days()}</Field.FieldLabel>
            <Input id="voucher-days" type="number" min={1} max={3650} step={1} bind:value={days} required />
          </Field.Field>
        {:else}
          <Field.Field>
            <Field.FieldLabel for="voucher-percent">{m.admin_vouchers_percent()}</Field.FieldLabel>
            <Input id="voucher-percent" type="number" min={1} max={MAX_DISCOUNT_PERCENT} step={1} bind:value={percent} required />
          </Field.Field>
        {/if}
        <Field.Field class="col-span-2 sm:col-span-1">
          <Field.FieldLabel for="voucher-note">{m.admin_vouchers_note()}</Field.FieldLabel>
          <Input
            id="voucher-note"
            bind:value={note}
            maxlength={120}
            placeholder={m.admin_vouchers_note_placeholder()}
            autocomplete="off"
          />
        </Field.Field>
        <Button type="submit" disabled={generating} class="col-span-2 sm:col-span-1">
          <TicketIcon class="size-4" aria-hidden="true" />
          {m.admin_vouchers_generate()}
        </Button>
      </form>

      {#if fresh.length > 0}
        <div class="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/8 p-4">
          <div class="flex items-center justify-between gap-4">
            <span class="text-sm font-medium">{m.admin_vouchers_new()}</span>
            <Button variant="outline" size="sm" onclick={() => copy(fresh.join("\n"), "all")}>
              {#if copied === "all"}
                <CheckIcon class="size-4" aria-hidden="true" />{m.admin_vouchers_copied()}
              {:else}
                <CopyIcon class="size-4" aria-hidden="true" />{m.admin_vouchers_copy_all()}
              {/if}
            </Button>
          </div>
          <ul class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {#each fresh as code (code)}
              <li class="rounded-lg bg-background/60 px-3 py-2 font-mono text-sm tracking-wider select-all">{code}</li>
            {/each}
          </ul>
        </div>
      {/if}
    </Card.Content>
  </Card.Root>

  <Card.Root class="border border-foreground/10">
    <Card.Content class="flex flex-col gap-4">
      <div class="flex w-fit gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label={m.admin_vouchers_col_status()}>
        {#each filters as [value, label] (value)}
          <button
            type="button"
            role="radio"
            aria-checked={filter === value}
            onclick={() => (filter = value)}
            class="rounded-md px-3 py-1.5 text-xs font-medium transition-colors {filter === value
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'}"
          >
            {label()}
          </button>
        {/each}
      </div>

      {#if !ready}
        <p class="text-sm text-muted-foreground">{m.common_loading()}</p>
      {:else if shown.length === 0}
        <p class="text-sm text-muted-foreground">{m.admin_vouchers_empty()}</p>
      {:else}
        <div class="-mx-6 overflow-x-auto px-6">
          <table class="w-full min-w-160 text-sm">
            <thead>
              <tr class="border-b border-foreground/10 text-left text-xs text-muted-foreground">
                <th class="py-2 pr-4 font-medium">{m.admin_vouchers_col_code()}</th>
                <th class="py-2 pr-4 font-medium">{m.admin_vouchers_col_days()}</th>
                <th class="py-2 pr-4 font-medium">{m.admin_vouchers_col_status()}</th>
                <th class="py-2 pr-4 font-medium">{m.admin_vouchers_col_created()}</th>
                <th class="py-2"><span class="sr-only">{m.common_delete()}</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-foreground/10">
              {#each shown as voucher (voucher.code)}
                {@const used = voucher.redeemedAt !== null}
                <tr>
                  <td class="py-3 pr-4">
                    <span class="flex items-center gap-1">
                      <span class="font-mono tracking-wider {used ? 'text-muted-foreground line-through' : ''}">{voucher.code}</span>
                      {#if !used}
                        <Button
                          variant="ghost"
                          size="icon"
                          class="size-7"
                          onclick={() => copy(voucher.code, voucher.code)}
                          aria-label={m.admin_vouchers_copy({ code: voucher.code })}
                          title={m.admin_vouchers_copy({ code: voucher.code })}
                        >
                          {#if copied === voucher.code}
                            <CheckIcon class="size-3.5" />
                          {:else}
                            <CopyIcon class="size-3.5" />
                          {/if}
                        </Button>
                      {/if}
                    </span>
                    {#if voucher.note}
                      <span class="block text-xs text-muted-foreground">{voucher.note}</span>
                    {/if}
                  </td>
                  <td class="py-3 pr-4">
                    {voucher.percent === null
                      ? m.admin_vouchers_day_count({ count: voucher.days })
                      : m.admin_vouchers_percent_off({ percent: voucher.percent })}
                  </td>
                  <td class="py-3 pr-4">
                    {#if used}
                      <span class="flex flex-col">
                        <Badge variant="secondary">
                          {m.admin_vouchers_used_by({ name: voucher.redeemedEmail ? displayName(voucher.redeemedEmail) : "?" })}
                        </Badge>
                        <span class="pt-1 text-xs text-muted-foreground">
                          {dateTime.format(voucher.redeemedAt ?? 0)}
                        </span>
                      </span>
                    {:else}
                      <Badge variant="outline">{m.admin_vouchers_unused()}</Badge>
                    {/if}
                  </td>
                  <td class="py-3 pr-4 text-muted-foreground">{dateTime.format(voucher.createdAt)}</td>
                  <td class="py-3 text-right">
                    {#if !used}
                      <Button
                        variant="ghost"
                        size="icon"
                        onclick={() => remove(voucher.code)}
                        aria-label={m.admin_vouchers_delete({ code: voucher.code })}
                        title={m.common_delete()}
                      >
                        <TrashIcon class="size-4 text-destructive" />
                      </Button>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </Card.Content>
  </Card.Root>
</div>
