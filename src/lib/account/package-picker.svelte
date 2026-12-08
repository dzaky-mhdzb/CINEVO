<script lang="ts">
	import { getLocale, m } from "#lib/i18n/index.js";
	import {
		discountPercent,
		formatRupiah,
		type PricePackage,
		payablePrice,
	} from "#lib/payments/packages.js";
	import { cn } from "#lib/utils.js";
	import CheckoutDialog from "./checkout-dialog.svelte";

	/**
	 * The packages on sale. Picking one opens the order to confirm, with a
	 * place for a discount code; only then does BinderPay's checkout open.
	 */
	let { packages }: { packages: PricePackage[] } = $props();

	const locale = $derived(getLocale());
	// The best value per day is the one to point at.
	const best = $derived(
		packages.length < 2
			? null
			: packages.reduce((a, b) =>
					payablePrice(b) / b.days < payablePrice(a) / a.days ? b : a,
				).id,
	);

	let chosen = $state<PricePackage | null>(null);
</script>

<section id="packages" aria-labelledby="packages-title" class="flex scroll-mt-24 flex-col gap-3">
  <h2 id="packages-title" class="text-sm font-medium">{m.payments_title()}</h2>
  <ul class="grid gap-3 sm:grid-cols-3">
    {#each packages as pkg (pkg.id)}
      {@const off = discountPercent(pkg)}
      <li>
        <button
          type="button"
          onclick={() => (chosen = pkg)}
          aria-label={m.payments_buy_label({
            count: pkg.days,
            price: formatRupiah(payablePrice(pkg), locale),
          })}
          class={cn(
            "relative flex h-full w-full flex-col items-start gap-1 rounded-2xl border p-4 text-left transition hover:border-primary/60 hover:bg-primary/8 disabled:opacity-60",
            pkg.id === best ? "border-primary/50 bg-primary/6" : "border-foreground/15 bg-card/60",
          )}
        >
          {#if off !== null}
            <span class="absolute top-3 right-3 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
              −{off}%
            </span>
          {/if}
          <span class="text-sm text-muted-foreground">{m.payments_days({ count: pkg.days })}</span>
          {#if off !== null}
            <span class="text-xs text-muted-foreground line-through">{formatRupiah(pkg.price, locale)}</span>
          {/if}
          <span class="text-xl font-medium tabular-nums">{formatRupiah(payablePrice(pkg), locale)}</span>
          <span class="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
            {m.payments_buy()}
          </span>
        </button>
      </li>
    {/each}
  </ul>
  <p class="text-xs text-muted-foreground">{m.payments_methods()}</p>
</section>

<CheckoutDialog bind:pkg={chosen} />
