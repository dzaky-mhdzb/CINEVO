<script lang="ts">
	import TicketIcon from "@lucide/svelte/icons/ticket";
	import { toast } from "svelte-sonner";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { m } from "#lib/i18n/index.js";
	import { invalidateAll } from "$app/navigation";
	import { redeemVoucher } from "./voucher.remote.ts";

	let { id = "voucher-code" }: { id?: string } = $props();

	let code = $state("");
	let busy = $state(false);
	let problem = $state<string | null>(null);

	function failure(cause: unknown): string {
		const body = (cause as { body?: { message?: unknown } } | null)?.body;
		return typeof body?.message === "string"
			? body.message
			: m.admin_users_failed();
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		problem = null;
		try {
			const outcome = await redeemVoucher({ code });
			if (!outcome.ok) {
				problem = outcome.message;
				return;
			}
			code = "";
			// The access period lives in the layouts' data: reload all of it,
			// which also lifts the expired screen and brings the addons back.
			await invalidateAll();
			toast.success(m.voucher_redeemed({ count: outcome.days }));
		} catch (cause) {
			problem = failure(cause);
		} finally {
			busy = false;
		}
	}
</script>

<form onsubmit={submit}>
  <Field.Field data-invalid={problem ? true : undefined}>
    <Field.FieldLabel for={id}>{m.voucher_label()}</Field.FieldLabel>
    <div class="flex gap-2">
      <Input
        {id}
        bind:value={code}
        placeholder="XXXX-XXXX-XXXX"
        autocomplete="off"
        autocapitalize="characters"
        spellcheck={false}
        maxlength={64}
        class="font-mono tracking-wider uppercase"
        required
      />
      <Button type="submit" disabled={busy}>
        <TicketIcon class="size-4" aria-hidden="true" />
        {m.voucher_redeem()}
      </Button>
    </div>
    {#if problem}
      <Field.FieldError>{problem}</Field.FieldError>
    {/if}
  </Field.Field>
</form>
