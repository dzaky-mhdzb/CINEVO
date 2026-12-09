<script lang="ts">
	import LogOutIcon from "@lucide/svelte/icons/log-out";
	import AccessCard from "#lib/account/access-card.svelte";
	import NavGroup from "#lib/components/layout/nav-group.svelte";
	import { Button } from "#lib/components/ui/button/index.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { SETTINGS_SECTIONS } from "#lib/settings/sections.js";
	import { signOut } from "../../../auth/auth.remote.ts";

	pageTitle.set(m.nav_settings());

	let { data } = $props();
</script>

<div class="flex flex-col gap-6">
  <h1 class="text-4xl font-medium tracking-tight">{m.nav_settings()}</h1>

  {#if data.access && !data.access.free}
    <!-- Free for now: no period runs, nothing to buy or redeem. -->
    <AccessCard
      expiresAt={data.access.expiresAt}
      neverActive={data.access.neverActive}
      packages={data.packages}
    />
  {/if}

  <NavGroup
    rows={SETTINGS_SECTIONS.map((entry) => ({
      href: entry.href,
      label: entry.label,
      description: entry.description,
      icon: entry.icon,
    }))}
  />
  <form {...signOut.for("settings-menu")}>
    <Button
      type="submit"
      variant="secondary"
      class="h-12 w-full rounded-full text-destructive"
    >
      <LogOutIcon data-icon="inline-start" />
      {m.common_sign_out()}
    </Button>
  </form>
</div>
