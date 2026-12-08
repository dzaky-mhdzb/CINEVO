<script lang="ts">
	import CalendarClockIcon from "@lucide/svelte/icons/calendar-clock";
	import GiftIcon from "@lucide/svelte/icons/gift";
	import InfinityIcon from "@lucide/svelte/icons/infinity";
	import { getLocale, m } from "#lib/i18n/index.js";
	import type { PricePackage } from "#lib/payments/packages.js";
	import PackagePicker from "./package-picker.svelte";
	import VoucherForm from "./voucher-form.svelte";

	/** An account on the built-in backend: its access period, null for no end. */
	let {
		expiresAt,
		neverActive = false,
		free = false,
		packages = [],
	}: {
		expiresAt: number | null;
		neverActive?: boolean;
		/** The admin runs the service for free: no period is enforced. */
		free?: boolean;
		/** Watch time on sale; empty when payments aren't set up. */
		packages?: PricePackage[];
	} = $props();

	const DAY_MS = 86_400_000;
	const daysLeft = $derived(
		expiresAt === null
			? null
			: Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY_MS)),
	);
	const until = $derived(
		expiresAt === null
			? ""
			: new Intl.DateTimeFormat(getLocale(), { dateStyle: "long" }).format(
					expiresAt,
				),
	);
	// The last week reads as a warning, unless nothing is enforced.
	const ending = $derived(!free && daysLeft !== null && daysLeft <= 7);
	// The period still runs while the service is free: say when it ends, if
	// there is any of it left.
	const paidLeft = $derived(
		free && !neverActive && daysLeft !== null && daysLeft > 0,
	);
</script>

<section
  aria-labelledby="access-title"
  class="flex flex-col gap-4 rounded-2xl border p-4 {ending
    ? 'border-destructive/40 bg-destructive/8'
    : 'border-primary/25 bg-primary/8'}"
>
  <div class="flex items-center gap-4">
    <span
      class="grid size-12 shrink-0 place-items-center rounded-xl {ending
        ? 'bg-destructive/15 text-destructive'
        : 'bg-primary/15 text-primary'}"
    >
      {#if daysLeft === null}
        <InfinityIcon class="size-6" aria-hidden="true" />
      {:else if free}
        <GiftIcon class="size-6" aria-hidden="true" />
      {:else}
        <CalendarClockIcon class="size-6" aria-hidden="true" />
      {/if}
    </span>
    <span class="flex min-w-0 flex-col gap-0.5">
      <span id="access-title" class="text-xs text-muted-foreground">
        {m.settings_access_title()}
      </span>
      {#if daysLeft === null}
        <span class="text-lg font-semibold">{m.settings_access_unlimited()}</span>
        <span class="text-sm text-muted-foreground">{m.settings_access_unlimited_hint()}</span>
      {:else if free}
        <span class="text-lg font-semibold">{m.access_free_status()}</span>
        <span class="text-sm text-muted-foreground">
          {paidLeft ? m.access_free_paid_until({ date: until }) : m.access_free_body()}
        </span>
      {:else if neverActive}
        <span class="text-lg font-semibold">{m.access_new_status()}</span>
        <span class="text-sm text-muted-foreground">{m.access_new_body()}</span>
      {:else}
        <span class="text-lg font-semibold tabular-nums">
          {m.settings_access_days_left({ count: daysLeft })}
        </span>
        <span class="text-sm text-muted-foreground">
          {daysLeft === 0
            ? m.access_expired_ended({ date: until })
            : m.settings_access_until({ date: until })}
        </span>
      {/if}
    </span>
  </div>
  {#if daysLeft !== null}
    {#if packages.length > 0}
      <PackagePicker {packages} />
    {/if}
    <VoucherForm id="access-voucher" />
  {/if}
</section>
