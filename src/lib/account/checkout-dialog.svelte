<script lang="ts">
	import DownloadIcon from "@lucide/svelte/icons/download";
	import LoaderIcon from "@lucide/svelte/icons/loader-circle";
	import RefreshIcon from "@lucide/svelte/icons/refresh-cw";
	import TicketIcon from "@lucide/svelte/icons/ticket";
	import XIcon from "@lucide/svelte/icons/x";
	import { toast } from "svelte-sonner";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { qrPath } from "#lib/device-link/qr.js";
	import { getLocale, m } from "#lib/i18n/index.js";
	import {
		formatRupiah,
		type PricePackage,
		payablePrice,
	} from "#lib/payments/packages.js";
	import { invalidateAll } from "$app/navigation";
	import {
		buyPackage,
		paymentStatus,
		pricePackage,
	} from "./payments.remote.ts";

	/**
	 * The order before it is placed (the package, a discount code, the total),
	 * then, on "Show QRIS code", the QRIS code itself to scan right here: no
	 * trip to a payment page. The dialog asks about the order every few seconds
	 * and closes itself once it is paid.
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
	let qr = $state<{
		orderId: string;
		qrContent: string;
		amount: number;
		expiresAt: number;
		days: number;
	} | null>(null);
	let expired = $state(false);
	let now = $state(Date.now());

	// Each package opens on a clean form.
	let shownFor: string | null = null;
	$effect.pre(() => {
		if (pkg && pkg.id !== shownFor) {
			code = "";
			applied = null;
			problem = null;
			paying = false;
			qr = null;
			expired = false;
		}
		shownFor = pkg?.id ?? null;
	});

	const price = $derived(pkg ? payablePrice(pkg) : 0);
	const total = $derived(applied?.amount ?? price);
	const qrCode = $derived(qr ? qrPath(qr.qrContent) : null);
	const left = $derived(qr ? Math.max(0, qr.expiresAt - now) : 0);
	const countdown = $derived(
		`${Math.floor(left / 60_000)}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, "0")}`,
	);

	/** How often the open code's order is asked about. */
	const POLL_MS = 4000;

	// While a code is up: tick the countdown, and ask whether it was paid.
	$effect(() => {
		const shown = qr;
		if (!shown || expired) {
			return;
		}
		let stopped = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const tick = setInterval(() => {
			now = Date.now();
		}, 1000);
		const check = async () => {
			if (stopped) {
				return;
			}
			try {
				const status = paymentStatus(shown.orderId);
				await status.refresh();
				const order = status.current;
				if (stopped) {
					return;
				}
				if (order?.status === "paid") {
					stopped = true;
					toast.success(m.payments_paid({ count: order.days }));
					qr = null;
					pkg = null;
					await invalidateAll();
					return;
				}
				if (
					!order ||
					order.status === "expired" ||
					order.status === "cancelled"
				) {
					expired = true;
					return;
				}
			} catch {
				// A hiccup: the next round asks again.
			}
			if (Date.now() > shown.expiresAt + 60_000) {
				expired = true;
				return;
			}
			timer = setTimeout(check, POLL_MS);
		};
		timer = setTimeout(check, POLL_MS);
		return () => {
			stopped = true;
			clearInterval(tick);
			clearTimeout(timer);
		};
	});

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
				const { ok: _ok, ...shown } = outcome;
				qr = shown;
				expired = false;
				now = Date.now();
			} else {
				toast.error(outcome.message);
			}
		} catch {
			toast.error(m.payments_unavailable());
		}
		paying = false;
	}

	/** The code as a PNG with a white margin: to pick from a payment app's gallery. */
	function saveImage() {
		if (!(qr && qrCode)) {
			return;
		}
		const scale = 12;
		const margin = 4;
		const side = (qrCode.size + margin * 2) * scale;
		const canvas = document.createElement("canvas");
		canvas.width = side;
		canvas.height = side;
		const context = canvas.getContext("2d");
		if (!context) {
			return;
		}
		context.fillStyle = "#fff";
		context.fillRect(0, 0, side, side);
		context.fillStyle = "#000";
		context.setTransform(scale, 0, 0, scale, margin * scale, margin * scale);
		context.fill(new Path2D(qrCode.d));
		const link = document.createElement("a");
		link.download = `QRIS-${qr.orderId}.png`;
		link.href = canvas.toDataURL("image/png");
		link.click();
	}

	function close() {
		// Closing an unpaid code leaves it payable: the background check still
		// adds the days if it is paid later.
		if (qr && !expired) {
			toast.info(m.payments_still_pending());
		}
		qr = null;
		pkg = null;
	}
</script>

<Dialog.Root
  open={pkg !== null}
  onOpenChange={(open) => {
    if (!(open || paying)) {
      close();
    }
  }}
>
  <Dialog.Content class="sm:max-w-md">
    {#if pkg && qr && qrCode}
      <Dialog.Header>
        <Dialog.Title>{m.checkout_qr_title()}</Dialog.Title>
        <Dialog.Description>{m.checkout_qr_description()}</Dialog.Description>
      </Dialog.Header>

      <div class="flex flex-col items-center gap-3">
        <div class="relative rounded-xl bg-white p-4 shadow-sm">
          <svg
            viewBox="0 0 {qrCode.size} {qrCode.size}"
            class="size-60 sm:size-64 {expired ? 'opacity-15' : ''}"
            shape-rendering="crispEdges"
            role="img"
            aria-label={m.checkout_qr_label({ order: qr.orderId })}
          >
            <path d={qrCode.d} fill="#000" />
          </svg>
        </div>
        <p class="text-2xl font-semibold tabular-nums">{formatRupiah(qr.amount, locale)}</p>
        {#if qr.amount > total}
          <p class="-mt-2 text-xs text-muted-foreground">
            {m.checkout_qr_fee({ fee: formatRupiah(qr.amount - total, locale) })}
          </p>
        {/if}
        {#if expired}
          <p class="text-center text-sm text-destructive" role="alert">{m.checkout_qr_expired()}</p>
        {:else}
          <p class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />
            {m.payments_waiting()}
            <span class="tabular-nums">· {m.checkout_qr_expires({ time: countdown })}</span>
          </p>
        {/if}
        <p class="font-mono text-xs text-muted-foreground">{m.checkout_qr_order({ order: qr.orderId })}</p>
      </div>

      {#if !expired}
        <p class="text-xs text-muted-foreground">{m.checkout_qr_same_phone()}</p>
      {/if}

      <Dialog.Footer class="gap-2">
        <Button variant="outline" onclick={close}>{m.checkout_qr_close()}</Button>
        {#if expired}
          <Button disabled={paying} onclick={pay}>
            {#if paying}
              <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />
            {:else}
              <RefreshIcon class="size-4" aria-hidden="true" />
            {/if}
            {m.checkout_qr_renew()}
          </Button>
        {:else}
          <Button onclick={saveImage}>
            <DownloadIcon class="size-4" aria-hidden="true" />
            {m.checkout_qr_save()}
          </Button>
        {/if}
      </Dialog.Footer>
    {:else if pkg}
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
        <Button variant="outline" disabled={paying} onclick={close}>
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
