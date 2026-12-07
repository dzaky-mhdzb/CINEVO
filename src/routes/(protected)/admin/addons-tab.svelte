<script lang="ts" module>
	export interface DefaultAddon {
		url: string;
		name: string | null;
		version: string | null;
		description: string | null;
		logo: string | null;
		types: string[];
		reachable: boolean;
	}
</script>

<script lang="ts">
	import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
	import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
	import PackageIcon from "@lucide/svelte/icons/package";
	import PuzzleIcon from "@lucide/svelte/icons/puzzle";
	import TrashIcon from "@lucide/svelte/icons/trash-2";
	import { toast } from "svelte-sonner";
	import IconChip from "#lib/admin/icon-chip.svelte";
	import { Badge } from "#lib/components/ui/badge/index.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import { m } from "#lib/i18n/index.js";
	import { refreshAll } from "$app/navigation";
	import {
		addDefaultAddon,
		moveDefaultAddon,
		removeDefaultAddon,
	} from "./default-addons.remote.ts";

	let { addons, ready }: { addons: DefaultAddon[]; ready: boolean } =
		$props();

	function failure(cause: unknown): string {
		const body = (cause as { body?: { message?: unknown } } | null)?.body;
		return typeof body?.message === "string"
			? body.message
			: m.admin_users_failed();
	}

	/** The host, never the path: an addon URL often carries its config. */
	function host(url: string): string {
		try {
			return new URL(url).host;
		} catch {
			return url;
		}
	}

	let url = $state("");
	let adding = $state(false);
	let addError = $state<string | null>(null);

	async function add(event: SubmitEvent) {
		event.preventDefault();
		adding = true;
		addError = null;
		try {
			const outcome = await addDefaultAddon({ url: url.trim() });
			if (!outcome.ok) {
				addError = outcome.message;
				return;
			}
			url = "";
			await refreshAll();
			toast.success(m.admin_addons_added());
		} catch (cause) {
			addError = failure(cause);
		} finally {
			adding = false;
		}
	}

	let busy = $state(false);

	async function move(addon: DefaultAddon, offset: -1 | 1) {
		busy = true;
		try {
			await moveDefaultAddon({ url: addon.url, offset });
			await refreshAll();
		} catch (cause) {
			toast.error(failure(cause));
		} finally {
			busy = false;
		}
	}

	let removing = $state<DefaultAddon | null>(null);
	let confirmOpen = $state(false);

	async function confirmRemove() {
		const addon = removing;
		if (addon === null) {
			return;
		}
		confirmOpen = false;
		try {
			await removeDefaultAddon({ url: addon.url });
			await refreshAll();
			toast.success(m.admin_addons_removed());
		} catch (cause) {
			toast.error(failure(cause));
		}
	}
</script>

<Card.Root class="border border-foreground/10">
  <Card.Header>
    <Card.Title class="flex items-center gap-3"><IconChip icon={PuzzleIcon} />{m.admin_tab_addons()}</Card.Title>
    <Card.Description>{m.admin_addons_description()}</Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-6">
    <form onsubmit={add}>
      <Field.Field data-invalid={addError ? true : undefined}>
        <Field.FieldLabel for="addon-url">{m.admin_addons_url()}</Field.FieldLabel>
        <div class="flex gap-2">
          <Input
            id="addon-url"
            type="url"
            bind:value={url}
            placeholder="https://…/manifest.json"
            autocomplete="off"
            spellcheck={false}
            required
          />
          <Button type="submit" disabled={adding}>{m.admin_addons_add()}</Button>
        </div>
        {#if addError}
          <Field.FieldError>{addError}</Field.FieldError>
        {/if}
      </Field.Field>
    </form>

    {#if !ready}
      <p class="text-sm text-muted-foreground">{m.common_loading()}</p>
    {:else if addons.length === 0}
      <p class="text-sm text-muted-foreground">{m.admin_addons_empty()}</p>
    {:else}
      <ol class="flex flex-col divide-y divide-foreground/10">
        {#each addons as addon, index (addon.url)}
          {@const name = addon.name ?? host(addon.url)}
          <li class="flex items-center gap-4 py-3">
            <span class="w-5 text-right text-xs text-muted-foreground tabular-nums">{index + 1}</span>
            <span class="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted">
              {#if addon.logo}
                <img src={addon.logo} alt="" class="size-full object-contain" loading="lazy" />
              {:else}
                <PackageIcon class="size-5 text-muted-foreground" aria-hidden="true" />
              {/if}
            </span>
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex flex-wrap items-center gap-2">
                <span class="truncate font-medium">{name}</span>
                {#if addon.version}
                  <span class="text-xs text-muted-foreground">v{addon.version}</span>
                {/if}
                {#if !addon.reachable}
                  <Badge variant="destructive">{m.admin_addons_unreachable()}</Badge>
                {/if}
              </span>
              <span class="truncate text-xs text-muted-foreground">
                {addon.description ?? host(addon.url)}
              </span>
              {#if addon.types.length > 0}
                <span class="flex flex-wrap gap-1 pt-1">
                  {#each addon.types as type (type)}
                    <Badge variant="outline">{type}</Badge>
                  {/each}
                </span>
              {/if}
            </span>
            <span class="flex shrink-0 gap-1">
              <Button
                variant="ghost"
                size="icon"
                disabled={busy || index === 0}
                onclick={() => move(addon, -1)}
                aria-label={m.admin_addons_move_up()}
                title={m.admin_addons_move_up()}
              >
                <ArrowUpIcon class="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={busy || index === addons.length - 1}
                onclick={() => move(addon, 1)}
                aria-label={m.admin_addons_move_down()}
                title={m.admin_addons_move_down()}
              >
                <ArrowDownIcon class="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onclick={() => {
                  removing = addon;
                  confirmOpen = true;
                }}
                aria-label={m.admin_addons_remove_confirm({ name })}
                title={m.common_remove()}
              >
                <TrashIcon class="size-4 text-destructive" />
              </Button>
            </span>
          </li>
        {/each}
      </ol>
    {/if}
  </Card.Content>
</Card.Root>

<Dialog.Root bind:open={confirmOpen}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>
        {m.admin_addons_remove_confirm({
          name: removing ? (removing.name ?? host(removing.url)) : "",
        })}
      </Dialog.Title>
    </Dialog.Header>
    <Dialog.Footer class="mt-4">
      <Button variant="outline" onclick={() => (confirmOpen = false)}>{m.common_cancel()}</Button>
      <Button variant="destructive" onclick={confirmRemove}>{m.common_remove()}</Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
