<script lang="ts">
	import HourglassIcon from "@lucide/svelte/icons/hourglass";
	import { getLocale, m } from "#lib/i18n/index.js";
	import type { PricePackage } from "#lib/payments/packages.js";
	import { resolve } from "$app/paths";
	import PackagePicker from "./package-picker.svelte";
	import VoucherForm from "./voucher-form.svelte";

	/**
	 * Shown in place of anything to watch once the access period has run out,
	 * or before it ever started (`neverActive`: signed up with no trial).
	 */
	let {
		expiresAt,
		neverActive = false,
		packages = [],
	}: {
		expiresAt: number | null;
		neverActive?: boolean;
		/** Watch time on sale; empty when payments aren't set up. */
		packages?: PricePackage[];
	} = $props();

	const ended = $derived(
		expiresAt === null || neverActive
			? null
			: new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(
					expiresAt,
				),
	);
</script>

<section
  aria-labelledby="expired-title"
  class="mx-auto my-8 flex w-full max-w-lg flex-col items-center gap-6 rounded-3xl border border-foreground/10 bg-card/70 p-6 text-center shadow-xl backdrop-blur sm:my-16 sm:p-10"
>
  <span class="grid size-16 place-items-center rounded-2xl bg-primary/15 text-primary">
    <HourglassIcon class="size-8" aria-hidden="true" />
  </span>
  <div class="flex flex-col gap-2">
    <h1 id="expired-title" class="text-2xl font-medium tracking-tight sm:text-3xl">
      {neverActive ? m.access_new_title() : m.access_expired_title()}
    </h1>
    <p class="text-muted-foreground">
      {neverActive ? m.access_new_body() : m.access_expired_body()}
    </p>
    {#if ended}
      <p class="text-xs text-muted-foreground">{m.access_expired_ended({ date: ended })}</p>
    {/if}
  </div>
  {#if packages.length > 0}
    <div class="w-full text-left">
      <PackagePicker {packages} />
    </div>
  {/if}
  <div class="w-full text-left">
    <VoucherForm id="expired-voucher" />
  </div>
  <div class="flex flex-col items-center gap-2 text-sm text-muted-foreground">
    <span>{m.access_expired_help()}</span>
    <a href={resolve("account")} class="font-medium text-primary underline-offset-4 hover:underline">
      {m.access_expired_account()}
    </a>
  </div>
</section>
