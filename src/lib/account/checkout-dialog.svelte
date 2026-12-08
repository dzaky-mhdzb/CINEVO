<script lang="ts">
	import LoaderIcon from "@lucide/svelte/icons/loader-circle";
	import TicketIcon from "@lucide/svelte/icons/ticket";
	import XIcon from "@lucide/svelte/icons/x";
	import { toast } from "svelte-sonner";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import {
		formatRupiah,
		type PricePackage,
		payablePrice,
	} from "#lib/payments/packages.js";
	import { buyPackage, pricePackage } from "./payments.remote.ts";

	/**
	 * The order before it is placed: the package, a discount code, the total.
	 * Nothing is ordered until "Continue to payment", which sends the browser
	 * to BinderPay's checkout.
	 */
	let {
		pkg = $bindable(null),
	}: {
		/** The package being bought; null closes the dialog. */
		pkg?: PricePackage | null;
	} = $props();

	const locale = $derived(getLocale());

	let code = $state("");
	let applied = $state<{
		code: string;
		percent: number;
		amount: number;
	} | null>(null);
	let problem = $state<string | null>(null);
	let applying = $state(false);
	let paying = $state(false);

	// Each package opens on a clean form.
	let shownFor: string | null = null;
	$effect.pre(() => {
		if (pkg && pkg.id !== shownFor) {
			code = "";
			applied = null;
			problem = null;
			paying = false;
		}
		shownFor = pkg?.id ?? null;
	});

	const price = $derived(pkg ? payablePrice(pkg) : 0);
	const total = $derived(applied?.amount ?? price);

	async function apply() {
		if (!pkg || code.trim() === "") {
			return;
		}
		applying = true;
		problem = null;
		try {
			const quote = await pricePackage({ packageId: pkg.id, voucher: code });
			if (quote.ok && quote.voucher) {
				applied = { ...quote.voucher, amount: quote.amount };
				code = quote.voucher.code;
			} else if (!quote.ok) {
				problem = quote.message;
			}
		} catch {
			problem = m.payments_unavailable();
		} finally {
			applying = false;
		}
	}

	function removeVoucher() {
		applied = null;
		code = "";
		problem = null;
	}

	async function pay() {
		if (!pkg) {
			return;
		}
		// A code typed in but not applied still counts, or stops the order.
		if (!applied && code.trim() !== "") {
			await apply();
			if (!applied) {
				return;
			}
		}
		paying = true;
		try {
			const outcome = await buyPackage({
				packageId: pkg.id,
				voucher: applied?.code ?? null,
			});
			if (outcome.ok) {
				window.location.assign(outcome.url);
				return;
			}
			toast.error(outcome.message);
		} catch {
			toast.error(m.payments_unavailable());
		}
		paying = false;
	}
</script>

<Dialog.Root
  open={pkg !== null}
  onOpenChange={(open) => {
    // Leaving for BinderPay: the dialog stays up until the page goes.
    if (!(open || paying)) {
      pkg = null;
    }
  }}
>
  <Dialog.Content class="sm:max-w-md">
    {#if pkg}
      <Dialog.Header>
        <Dialog.Title>{m.checkout_title()}</Dialog.Title>
        <Dialog.Description>{m.checkout_description()}</Dialog.Description>
      </Dialog.Header>

      <dl class="flex flex-col gap-2 rounded-xl border border-foreground/10 bg-muted/30 p-4 text-sm">
        <div class="flex items-center justify-between gap-4">
          <dt class="text-muted-foreground">{m.checkout_package()}</dt>
          <dd class="font-medium">{m.payments_days({ count: pkg.days })}</dd>
        </div>
        <div class="flex items-center justify-between gap-4">
          <dt class="text-muted-foreground">{m.checkout_price()}</dt>
          <dd class="tabular-nums">
            {#if price < pkg.price}
              <span class="mr-1 text-xs text-muted-foreground line-through">{formatRupiah(pkg.price, locale)}</span>
            {/if}
            {formatRupiah(price, locale)}
          </dd>
        </div>
        {#if applied}
          <div class="flex items-center justify-between gap-4 text-primary">
            <dt>{m.checkout_voucher_line({ percent: applied.percent })}</dt>
            <dd class="tabular-nums">−{formatRupiah(price - applied.amount, locale)}</dd>
          </div>
        {/if}
        <div class="mt-1 flex items-center justify-between gap-4 border-t border-foreground/10 pt-3">
          <dt class="font-medium">{m.checkout_total()}</dt>
          <dd class="text-xl font-semibold tabular-nums">{formatRupiah(total, locale)}</dd>
        </div>
      </dl>

      <form
        onsubmit={(event) => {
          event.preventDefault();
          void apply();
        }}
      >
        <Field.Field data-invalid={problem ? true : undefined}>
          <Field.FieldLabel for="checkout-voucher">{m.checkout_voucher_label()}</Field.FieldLabel>
          {#if applied}
            <div class="flex items-center justify-between gap-2 rounded-md border border-primary/40 bg-primary/8 px-3 py-2">
              <span class="flex items-center gap-2 font-mono text-sm tracking-wider">
                <TicketIcon class="size-4 text-primary" aria-hidden="true" />{applied.code}
              </span>
              <Button variant="ghost" size="icon" class="size-7" onclick={removeVoucher} aria-label={m.checkout_voucher_remove()}>
                <XIcon class="size-4" aria-hidden="true" />
              </Button>
            </div>
          {:else}
            <div class="flex gap-2">
              <Input
                id="checkout-voucher"
                bind:value={code}
                placeholder="XXXX-XXXX-XXXX"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck={false}
                maxlength={64}
                class="font-mono tracking-wider uppercase"
              />
              <Button type="submit" variant="outline" disabled={applying || code.trim() === ""}>
                {#if applying}
                  <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />
                {/if}
                {m.checkout_voucher_apply()}
              </Button>
            </div>
          {/if}
          {#if problem}
            <Field.FieldError>{problem}</Field.FieldError>
          {/if}
        </Field.Field>
      </form>

      <p class="text-xs text-muted-foreground">{m.payments_methods()}</p>

      <Dialog.Footer class="gap-2">
        <Button variant="outline" disabled={paying} onclick={() => (pkg = null)}>
          {m.checkout_cancel()}
        </Button>
        <Button disabled={paying || applying} onclick={pay}>
          {#if paying}
            <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />
          {/if}
          {m.checkout_continue()}
        </Button>
      </Dialog.Footer>
    {/if}
  </Dialog.Content>
</Dialog.Root>
