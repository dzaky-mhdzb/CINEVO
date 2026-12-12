<script lang="ts">
	import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
	import DownloadIcon from "@lucide/svelte/icons/download";
	import LayersIcon from "@lucide/svelte/icons/layers";
	import LogOutIcon from "@lucide/svelte/icons/log-out";
	import MonitorDownIcon from "@lucide/svelte/icons/monitor-down";
	import PencilIcon from "@lucide/svelte/icons/pencil";
	import SettingsIcon from "@lucide/svelte/icons/settings";
	import ShieldIcon from "@lucide/svelte/icons/shield";
	import TvIcon from "@lucide/svelte/icons/tv";
	import UserPenIcon from "@lucide/svelte/icons/user-pen";
	import AccessCard from "#lib/account/access-card.svelte";
	import { ACCOUNT_SECTIONS } from "#lib/account/sections.js";
	import {
		installPrompt,
		runningInstalled,
	} from "#lib/components/chrome/install-prompt.svelte.js";
	import ProfileAvatar from "#lib/components/chrome/profile-avatar.svelte";
	import NavGroup, {
		type NavRow,
	} from "#lib/components/layout/nav-group.svelte";
	import { Button } from "#lib/components/ui/button/index.js";
	import { insideAndroidApp } from "#lib/core/android-app.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { insideDesktopApp } from "#lib/player/desktop-mpv.js";
	import { resolve } from "$app/paths";
	import { signOut } from "../../../auth/auth.remote.ts";

	pageTitle.set(m.nav_account());

	let { data } = $props();

	// Not offered inside the installed app or the desktop app; known only in
	// the browser, so the server renders without it.
	let canInstall = $state(false);
	$effect(() => {
		canInstall = !(
			insideDesktopApp() ||
			insideAndroidApp() ||
			runningInstalled()
		);
	});

	// On a phone this is the Profile tab: it also holds what the tab bar has
	// no room for.
	const placeRows: NavRow[] = [
		{
			href: resolve("settings/profile"),
			label: m.profiles_edit(),
			icon: UserPenIcon,
		},
		{
			href: resolve("collections"),
			label: m.nav_collections(),
			icon: LayersIcon,
		},
		{
			href: resolve("downloads"),
			label: m.nav_downloads(),
			icon: DownloadIcon,
		},
		{ href: resolve("settings"), label: m.nav_settings(), icon: SettingsIcon },
	];
	// Approves the QR code a TV or a computer shows (`auth/qr`): only an
	// account on this server can vouch for a device.
	const linkRows = $derived<NavRow[]>(
		data.onBuiltIn
			? [{ href: resolve("link"), label: m.link_title(), icon: TvIcon }]
			: [],
	);

	// On a phone this page is the account menu: the desktop's is the avatar
	// dropdown in `(app)/+layout.svelte`. Both open the same install dialog
	// (`install-dialog.svelte`, where the Android app is offered too): an
	// entry added to one menu belongs in the other.
	const appRows = $derived<NavRow[]>([
		...(canInstall
			? [
					{
						label: m.shell_install_app(),
						icon: MonitorDownIcon,
						onclick: () => installPrompt.openDialog(),
					},
				]
			: []),
		...(data.isAdmin
			? [{ href: data.adminHref, label: m.admin_title(), icon: ShieldIcon }]
			: []),
	]);
</script>

<div class="flex flex-col gap-6">
  <!-- The way in to the profile's name and picture: there is no picker any more. -->
  <a
    href={resolve("settings/profile")}
    class="-m-2 flex items-center gap-4 rounded-2xl p-2 transition-colors active:bg-foreground/5"
  >
    <span class="relative size-16 shrink-0">
      <span
        class="block size-full overflow-hidden rounded-full ring-1 ring-white/10"
      >
        <ProfileAvatar profile={data.profile} />
      </span>
      <span
        class="absolute -right-0.5 -bottom-0.5 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground ring-2 ring-background"
      >
        <PencilIcon class="size-3" />
        <span class="sr-only">{m.profiles_edit()}</span>
      </span>
    </span>
    <span class="flex min-w-0 flex-1 flex-col">
      <h1 class="truncate text-3xl font-medium tracking-tight">
        {data.profile.name}
      </h1>
      {#if data.user?.email}
        <span class="truncate text-sm text-muted-foreground">
          {data.user.email}
        </span>
      {/if}
    </span>
    <ChevronRightIcon class="size-5 shrink-0 text-muted-foreground" />
  </a>
  {#if data.access && !data.access.free}
    <!-- Free for now: no period runs, nothing to buy or redeem. -->
    <AccessCard
      expiresAt={data.access.expiresAt}
      neverActive={data.access.neverActive}
      packages={data.packages}
    />
  {/if}
  <NavGroup rows={[...placeRows, ...linkRows]} />
  <NavGroup
    title={m.nav_account()}
    rows={ACCOUNT_SECTIONS.map((entry) => ({
      href: entry.href,
      label: entry.label,
      description: entry.description,
      icon: entry.icon,
    }))}
  />
  {#if appRows.length > 0}
    <NavGroup title={m.account_group_app()} rows={appRows} />
  {/if}
  <form {...signOut.for("account-menu")}>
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
