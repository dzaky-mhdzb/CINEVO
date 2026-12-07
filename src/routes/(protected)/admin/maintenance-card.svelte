<script lang="ts">
	import ConstructionIcon from "@lucide/svelte/icons/construction";
	import { toast } from "svelte-sonner";
	import IconChip from "#lib/admin/icon-chip.svelte";
	import {
		MAX_MAINTENANCE_MESSAGE,
		type MaintenanceState,
	} from "#lib/admin/maintenance.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Switch } from "#lib/components/ui/switch/index.js";
	import { m } from "#lib/i18n/index.js";
	import { refreshAll } from "$app/navigation";
	import { setMaintenanceMode } from "./maintenance.remote.ts";

	let { current }: { current: MaintenanceState } = $props();

	// Seeded once: the admin's edits stay put while the page refreshes.
	let message = $state("");
	let enabled = $state(false);
	let seeded = false;
	$effect.pre(() => {
		if (!seeded) {
			message = current.message;
			enabled = current.enabled;
			seeded = true;
		}
	});

	let saving = $state(false);
	async function save(next: boolean) {
		saving = true;
		try {
			const saved = await setMaintenanceMode({ enabled: next, message });
			enabled = saved.enabled;
			message = saved.message;
			await refreshAll();
			toast.success(
				saved.enabled
					? m.admin_maintenance_on_toast()
					: m.admin_maintenance_off_toast(),
			);
		} catch {
			enabled = current.enabled;
			toast.error(m.admin_users_failed());
		} finally {
			saving = false;
		}
	}
</script>

<Card.Root class="border {enabled ? 'border-destructive/50 bg-destructive/6' : 'border-foreground/10'}">
  <Card.Header>
    <Card.Title class="flex items-center gap-3">
      <IconChip icon={ConstructionIcon} />{m.admin_maintenance_title()}
    </Card.Title>
    <Card.Description>
      {enabled ? m.admin_maintenance_on_description() : m.admin_maintenance_off_description()}
    </Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-4">
    <Field.Field orientation="horizontal" class="items-center justify-between">
      <Field.FieldLabel for="maintenance-switch">{m.admin_maintenance_switch()}</Field.FieldLabel>
      <Switch
        id="maintenance-switch"
        checked={enabled}
        disabled={saving}
        onCheckedChange={(next) => {
          enabled = next;
          void save(next);
        }}
      />
    </Field.Field>
    <Field.Field>
      <Field.FieldLabel for="maintenance-message">{m.admin_maintenance_message()}</Field.FieldLabel>
      <textarea
        id="maintenance-message"
        bind:value={message}
        rows={3}
        maxlength={MAX_MAINTENANCE_MESSAGE}
        class="w-full rounded-md border border-input bg-transparent p-3 text-sm"
      ></textarea>
    </Field.Field>
    <div class="flex justify-end">
      <Button variant="outline" disabled={saving} onclick={() => save(enabled)}>
        {m.admin_maintenance_save_message()}
      </Button>
    </div>
  </Card.Content>
</Card.Root>
