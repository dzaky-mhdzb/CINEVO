<script lang="ts">
	import CheckIcon from "@lucide/svelte/icons/check";
	import CopyIcon from "@lucide/svelte/icons/copy";
	import GiftIcon from "@lucide/svelte/icons/gift";
	import KeyRoundIcon from "@lucide/svelte/icons/key-round";
	import PlusIcon from "@lucide/svelte/icons/plus";
	import ReceiptIcon from "@lucide/svelte/icons/receipt";
	import TagIcon from "@lucide/svelte/icons/tag";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import { toast } from "svelte-sonner";
	import IconChip from "#lib/admin/icon-chip.svelte";
	import type { OrderStatus, PaymentOrder } from "#lib/backend/payments.js";
	import { Badge } from "#lib/components/ui/badge/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { Switch } from "#lib/components/ui/switch/index.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import {
		discountPercent,
		formatRupiah,
		MIN_PRICE,
		type PackageProblem,
		type PricePackage,
		payablePrice,
	} from "#lib/payments/packages.js";
	import type { GatewayView } from "#lib/services/payments.service.js";
	import { refreshAll } from "$app/navigation";
	import {
		saveGateway,
		savePackages,
		setPaymentRequired,
	} from "./payments.remote.ts";

	let {
		payments,
		ready,
	}: {
		payments: {
			/** Off: the service is free, and nothing is sold. */
			required: boolean;
			packages: PricePackage[];
			gateway: GatewayView;
			orders: PaymentOrder[];
			webhookUrl: string;
		} | null;
		ready: boolean;
	} = $props();

	const locale = $derived(getLocale());
	const dateTime = $derived(
		new Intl.DateTimeFormat(locale, {
			dateStyle: "medium",
			timeStyle: "short",
		}),
	);

	// The editor's own copy: rows change freely until Save.
	interface Row {
		key: number;
		id?: string;
		days: number;
		price: number;
		discountPrice: number | null;
	}
	let nextKey = 0;
	const toRows = (packages: PricePackage[]): Row[] =>
		packages.map((pkg) => ({ ...pkg, key: nextKey++ }));
	let rows = $state<Row[]>([]);
	let seeded = $state(false);
	$effect(() => {
		if (payments && !seeded) {
			rows = toRows(payments.packages);
			partnerId = payments.gateway.partnerId;
			production = payments.gateway.production;
			required = payments.required;
			seeded = true;
		}
	});

	function addRow() {
		const longest = rows.reduce((max, row) => Math.max(max, row.days), 0);
		rows = [
			...rows,
			{
				key: nextKey++,
				days: longest + 1,
				price: MIN_PRICE,
				discountPrice: null,
			},
		];
	}

	const problems: Record<PackageProblem, () => string> = {
		empty: m.admin_payments_problem_empty,
		too_many: m.admin_payments_problem_too_many,
		days: m.admin_payments_problem_days,
		price: () =>
			m.admin_payments_problem_price({ min: formatRupiah(MIN_PRICE, locale) }),
		discount: m.admin_payments_problem_discount,
		duplicate_days: m.admin_payments_problem_duplicate,
	};

	let savingPackages = $state(false);
	async function submitPackages(event: SubmitEvent) {
		event.preventDefault();
		savingPackages = true;
		try {
			const result = await savePackages({
				packages: rows.map(({ id, days, price, discountPrice }) => ({
					id,
					days: Number(days),
					price: Number(price),
					discountPrice:
						discountPrice === null || String(discountPrice) === ""
							? null
							: Number(discountPrice),
				})),
			});
			if (result.ok) {
				rows = toRows(result.packages);
				await refreshAll();
				toast.success(m.admin_payments_packages_saved());
			} else {
				toast.error(problems[result.problem]());
			}
		} catch {
			toast.error(m.admin_users_failed());
		} finally {
			savingPackages = false;
		}
	}

	let required = $state(true);
	let savingRequired = $state(false);
	async function saveRequired(next: boolean) {
		savingRequired = true;
		try {
			required = (await setPaymentRequired({ required: next })).required;
			await refreshAll();
			toast.success(
				required
					? m.admin_payments_required_on()
					: m.admin_payments_required_off(),
			);
		} catch {
			required = payments?.required ?? true;
			toast.error(m.admin_users_failed());
		} finally {
			savingRequired = false;
		}
	}

	let partnerId = $state("");
	let production = $state(false);
	let privateKey = $state("");
	let savingGateway = $state(false);
	async function submitGateway(generate: boolean) {
		savingGateway = true;
		try {
			const result = await saveGateway({
				partnerId,
				production,
				privateKey: generate ? "generate" : privateKey.trim() || null,
			});
			if (result.ok) {
				privateKey = "";
				await refreshAll();
				toast.success(
					generate
						? m.admin_payments_key_generated()
						: m.admin_payments_gateway_saved(),
				);
			} else {
				toast.error(m.admin_payments_key_invalid());
			}
		} catch {
			toast.error(m.admin_users_failed());
		} finally {
			savingGateway = false;
		}
	}

	let copied = $state<string | null>(null);
	async function copy(text: string, key: string) {
		try {
			await navigator.clipboard.writeText(text);
			copied = key;
			setTimeout(() => {
				if (copied === key) {
					copied = null;
				}
			}, 1500);
		} catch {
			toast.error(m.admin_users_failed());
		}
	}

	const statusLabel: Record<OrderStatus, () => string> = {
		pending: m.admin_payments_status_pending,
		paid: m.admin_payments_status_paid,
		expired: m.admin_payments_status_expired,
		cancelled: m.admin_payments_status_cancelled,
	};
</script>

{#snippet copyable(label: string, value: string, key: string, multiline: boolean)}
  <Field.Field>
    <div class="flex items-center justify-between gap-2">
      <Field.FieldLabel for={`copy-${key}`}>{label}</Field.FieldLabel>
      <Button variant="outline" size="sm" onclick={() => copy(value, key)}>
        {#if copied === key}
          <CheckIcon class="size-4" aria-hidden="true" />{m.admin_vouchers_copied()}
        {:else}
          <CopyIcon class="size-4" aria-hidden="true" />{m.admin_payments_copy()}
        {/if}
      </Button>
    </div>
    {#if multiline}
      <textarea
        id={`copy-${key}`}
        readonly
        rows={6}
        class="w-full rounded-md border border-input bg-muted/40 p-3 font-mono text-xs select-all"
      >{value}</textarea>
    {:else}
      <Input id={`copy-${key}`} readonly value={value} class="font-mono text-xs" />
    {/if}
  </Field.Field>
{/snippet}

{#if !ready || payments === null}
  <p class="text-sm text-muted-foreground">{m.common_loading()}</p>
{:else}
  <div class="flex flex-col gap-6">
    <Card.Root class="border {required ? 'border-foreground/10' : 'border-primary/40 bg-primary/6'}">
      <Card.Header>
        <Card.Title class="flex items-center gap-3"><IconChip icon={GiftIcon} />{m.admin_payments_required_title()}</Card.Title>
        <Card.Description>
          {required ? m.admin_payments_required_on_description() : m.admin_payments_required_off_description()}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <Field.Field orientation="horizontal" class="items-center justify-between">
          <Field.FieldLabel for="payments-required">{m.admin_payments_required_switch()}</Field.FieldLabel>
          <Switch
            id="payments-required"
            checked={required}
            disabled={savingRequired}
            onCheckedChange={(next) => {
              required = next;
              void saveRequired(next);
            }}
          />
        </Field.Field>
      </Card.Content>
    </Card.Root>

    <Card.Root class="border border-foreground/10">
      <Card.Header>
        <Card.Title class="flex items-center gap-3"><IconChip icon={TagIcon} />{m.admin_payments_packages_title()}</Card.Title>
        <Card.Description>{m.admin_payments_packages_description()}</Card.Description>
      </Card.Header>
      <Card.Content>
        <form onsubmit={submitPackages} class="flex flex-col gap-4">
          <ul class="flex flex-col gap-3">
            {#each rows as row, index (row.key)}
              {@const preview = {
                id: "",
                days: Number(row.days),
                price: Number(row.price),
                discountPrice:
                  row.discountPrice === null || String(row.discountPrice) === ""
                    ? null
                    : Number(row.discountPrice),
              }}
              {@const off = discountPercent(preview)}
              <li class="grid grid-cols-2 items-end gap-3 rounded-xl border border-foreground/10 p-3 sm:grid-cols-[7rem_1fr_1fr_auto]">
                <Field.Field>
                  <Field.FieldLabel for={`pkg-days-${row.key}`}>{m.admin_payments_days()}</Field.FieldLabel>
                  <Input id={`pkg-days-${row.key}`} type="number" min={1} max={3650} step={1} bind:value={row.days} required />
                </Field.Field>
                <Field.Field>
                  <Field.FieldLabel for={`pkg-price-${row.key}`}>{m.admin_payments_price()}</Field.FieldLabel>
                  <Input id={`pkg-price-${row.key}`} type="number" min={MIN_PRICE} step={500} bind:value={row.price} required />
                </Field.Field>
                <Field.Field class="col-span-2 sm:col-span-1">
                  <Field.FieldLabel for={`pkg-discount-${row.key}`}>{m.admin_payments_discount_price()}</Field.FieldLabel>
                  <Input
                    id={`pkg-discount-${row.key}`}
                    type="number"
                    min={MIN_PRICE}
                    step={500}
                    bind:value={row.discountPrice}
                    placeholder={m.admin_payments_discount_none()}
                  />
                </Field.Field>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={m.admin_payments_remove({ count: Number(row.days) })}
                  onclick={() => (rows = rows.filter((_, at) => at !== index))}
                  class="col-span-2 justify-self-end sm:col-span-1"
                >
                  <TrashIcon class="size-4" aria-hidden="true" />
                </Button>
                <p class="col-span-2 text-xs text-muted-foreground sm:col-span-4">
                  {m.admin_payments_preview({
                    count: preview.days || 0,
                    price: formatRupiah(payablePrice(preview) || 0, locale),
                  })}
                  {#if off !== null}
                    <span class="text-primary">· −{off}%</span>
                  {/if}
                </p>
              </li>
            {/each}
          </ul>
          <div class="flex flex-wrap justify-between gap-3">
            <Button variant="outline" onclick={addRow} disabled={rows.length >= 12}>
              <PlusIcon class="size-4" aria-hidden="true" />{m.admin_payments_add()}
            </Button>
            <Button type="submit" disabled={savingPackages}>{m.admin_payments_save()}</Button>
          </div>
        </form>
      </Card.Content>
    </Card.Root>

    <Card.Root class="border border-foreground/10">
      <Card.Header>
        <Card.Title class="flex items-center gap-3"><IconChip icon={KeyRoundIcon} />BinderPay</Card.Title>
        <Card.Description>{m.admin_payments_gateway_description()}</Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-5">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          {#if payments.gateway.publicKey && payments.gateway.partnerId}
            <Badge>{m.admin_payments_gateway_ready()}</Badge>
          {:else}
            <Badge variant="secondary">{m.admin_payments_gateway_off()}</Badge>
          {/if}
          <Badge variant="outline">
            {payments.gateway.production ? m.admin_payments_mode_production() : m.admin_payments_mode_sandbox()}
          </Badge>
        </div>
        <form
          onsubmit={(event) => {
            event.preventDefault();
            void submitGateway(false);
          }}
          class="flex flex-col gap-4"
        >
          <Field.Field>
            <Field.FieldLabel for="binderpay-partner">{m.admin_payments_partner_id()}</Field.FieldLabel>
            <Input id="binderpay-partner" bind:value={partnerId} autocomplete="off" placeholder="BP123456" />
          </Field.Field>
          <Field.Field orientation="horizontal" class="items-center justify-between">
            <Field.FieldLabel for="binderpay-production">{m.admin_payments_mode_production()}</Field.FieldLabel>
            <Switch id="binderpay-production" bind:checked={production} />
          </Field.Field>
          <Field.Field>
            <Field.FieldLabel for="binderpay-key">{m.admin_payments_private_key()}</Field.FieldLabel>
            <textarea
              id="binderpay-key"
              bind:value={privateKey}
              rows={4}
              autocomplete="off"
              spellcheck="false"
              placeholder={payments.gateway.publicKey
                ? m.admin_payments_private_key_kept()
                : "PEM (RSA, PKCS#8)"}
              class="w-full rounded-md border border-input bg-transparent p-3 font-mono text-xs"
            ></textarea>
            <Field.FieldDescription>{m.admin_payments_private_key_hint()}</Field.FieldDescription>
          </Field.Field>
          <div class="flex flex-wrap justify-end gap-3">
            <Button variant="outline" disabled={savingGateway} onclick={() => submitGateway(true)}>
              <KeyRoundIcon class="size-4" aria-hidden="true" />{m.admin_payments_generate_key()}
            </Button>
            <Button type="submit" disabled={savingGateway}>{m.admin_payments_save()}</Button>
          </div>
        </form>
        {#if payments.gateway.publicKey}
          {@render copyable(m.admin_payments_public_key(), payments.gateway.publicKey, "public", true)}
        {/if}
        {@render copyable(m.admin_payments_webhook(), payments.webhookUrl, "webhook", false)}
      </Card.Content>
    </Card.Root>

    <Card.Root class="border border-foreground/10">
      <Card.Header>
        <Card.Title class="flex items-center gap-3"><IconChip icon={ReceiptIcon} />{m.admin_payments_orders_title()}</Card.Title>
      </Card.Header>
      <Card.Content>
        {#if payments.orders.length === 0}
          <p class="text-sm text-muted-foreground">{m.admin_payments_orders_empty()}</p>
        {:else}
          <div class="-mx-6 overflow-x-auto px-6">
            <table class="w-full min-w-160 text-sm">
              <thead>
                <tr class="border-b border-foreground/10 text-left text-xs text-muted-foreground">
                  <th class="py-2 pr-4 font-medium">{m.admin_payments_col_date()}</th>
                  <th class="py-2 pr-4 font-medium">{m.admin_payments_col_account()}</th>
                  <th class="py-2 pr-4 font-medium">{m.admin_payments_days()}</th>
                  <th class="py-2 pr-4 font-medium">{m.admin_payments_col_amount()}</th>
                  <th class="py-2 font-medium">{m.admin_vouchers_col_status()}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-foreground/10">
                {#each payments.orders as order (order.orderId)}
                  <tr>
                    <td class="py-3 pr-4 whitespace-nowrap text-muted-foreground">{dateTime.format(order.createdAt)}</td>
                    <td class="py-3 pr-4">
                      <span class="block truncate">{order.email}</span>
                      <span class="font-mono text-xs text-muted-foreground">{order.orderId}</span>
                    </td>
                    <td class="py-3 pr-4 tabular-nums">{order.days}</td>
                    <td class="py-3 pr-4 tabular-nums">
                      {formatRupiah(order.amount, locale)}
                      {#if order.voucherCode}
                        <span class="block font-mono text-xs text-muted-foreground" title={m.admin_payments_voucher()}>
                          {order.voucherCode}
                        </span>
                      {/if}
                    </td>
                    <td class="py-3">
                      <Badge variant={order.status === "paid" ? "default" : order.status === "pending" ? "outline" : "secondary"}>
                        {statusLabel[order.status]()}
                      </Badge>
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
{/if}
