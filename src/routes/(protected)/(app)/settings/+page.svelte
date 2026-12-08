<script lang="ts">
	import AccessCard from "#lib/account/access-card.svelte";
	import NavGroup from "#lib/components/layout/nav-group.svelte";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { SETTINGS_SECTIONS } from "#lib/settings/sections.js";

	pageTitle.set(m.nav_settings());

	let { data } = $props();
</script>

<div class="flex flex-col gap-6">
  <h1 class="text-4xl font-medium tracking-tight">{m.nav_settings()}</h1>

  {#if data.access}
    <AccessCard
      expiresAt={data.access.expiresAt}
      neverActive={data.access.neverActive}
      free={data.access.free}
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
</div>
