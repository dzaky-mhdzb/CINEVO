<script lang="ts">
	import CodeIcon from "@lucide/svelte/icons/code";
	import MessageCircleIcon from "@lucide/svelte/icons/message-circle";
	import NavGroup, {
		type NavRow,
	} from "#lib/components/layout/nav-group.svelte";
	import { APP_NAME, DISCORD_URL, SOURCE_URL } from "#lib/core/brand.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";

	pageTitle.set(m.settings_section_about());

	const rows: NavRow[] = [
		...(DISCORD_URL
			? [
					{
						href: DISCORD_URL,
						external: true,
						label: m.about_discord(),
						description: m.about_discord_description(),
						icon: MessageCircleIcon,
					},
				]
			: []),
		{
			href: SOURCE_URL,
			external: true,
			label: m.about_source(),
			description: m.about_source_description(),
			icon: CodeIcon,
		},
	];
</script>

<div class="flex flex-col gap-6">
  <div class="flex items-center gap-4">
    <img src="/logo.webp" alt="" width={56} height={56} class="size-14 rounded-xl" />
    <div class="flex flex-col">
      <p class="text-xl font-medium">{APP_NAME}</p>
      <p class="text-sm text-muted-foreground">{m.about_tagline()}</p>
    </div>
  </div>
  <NavGroup {rows} />
</div>
