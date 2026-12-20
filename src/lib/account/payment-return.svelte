<script lang="ts">
	import { toast } from "svelte-sonner";
	import { m } from "#lib/i18n/index.js";
	import { goto, invalidateAll } from "$app/navigation";
	import { resolve } from "$app/paths";
	import { page } from "$app/state";
	import { paymentStatus } from "./payments.remote.ts";

	/**
	 * Back from BinderPay's hosted checkout (`?order=…`, orders opened before
	 * the QRIS code moved onto our own page): waits for the payment to land,
	 * then reloads the access period and drops the parameter. The webhook usually
	 * beats the buyer back; asking BinderPay covers it when it doesn't.
	 */
	const POLL_MS = 3000;
	const GIVE_UP_MS = 3 * 60 * 1000;

	const orderId = $derived(page.url.searchParams.get("order"));

	$effect(() => {
		const id = orderId;
		if (!id) {
			return;
		}
		let stopped = false;
		const started = Date.now();
		const waiting = toast.loading(m.payments_waiting(), { id: `order-${id}` });

		const finish = async (message: () => void) => {
			stopped = true;
			message();
			await invalidateAll();
			// Checkout always comes back to the account page.
			await goto(resolve("account"), { replaceState: true });
		};

		const check = async () => {
			if (stopped) {
				return;
			}
			try {
				const status = paymentStatus(id);
				await status.refresh();
				const order = status.current;
				if (order?.status === "paid") {
					await finish(() =>
						toast.success(m.payments_paid({ count: order.days }), {
							id: waiting,
						}),
					);
					return;
				}
				if (
					!order ||
					order.status === "expired" ||
					order.status === "cancelled"
				) {
					await finish(() =>
						toast.error(m.payments_not_paid(), { id: waiting }),
					);
					return;
				}
			} catch {
				// A hiccup: the next round asks again.
			}
			if (Date.now() - started > GIVE_UP_MS) {
				await finish(() =>
					toast.info(m.payments_still_pending(), { id: waiting }),
				);
				return;
			}
			setTimeout(check, POLL_MS);
		};
		void check();
		return () => {
			stopped = true;
		};
	});
</script>
