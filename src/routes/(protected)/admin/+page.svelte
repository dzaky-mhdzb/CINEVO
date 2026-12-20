<script lang="ts">
	import ArrowUpRightIcon from "@lucide/svelte/icons/arrow-up-right";
	import BellIcon from "@lucide/svelte/icons/bell";
	import CreditCardIcon from "@lucide/svelte/icons/credit-card";
	import LayoutDashboardIcon from "@lucide/svelte/icons/layout-dashboard";
	import LogOutIcon from "@lucide/svelte/icons/log-out";
	import PuzzleIcon from "@lucide/svelte/icons/puzzle";
	import ServerIcon from "@lucide/svelte/icons/server";
	import SettingsIcon from "@lucide/svelte/icons/settings";
	import TicketIcon from "@lucide/svelte/icons/ticket";
	import UsersIcon from "@lucide/svelte/icons/users";
	import type { Component } from "svelte";
	import {
		ADMIN_TABS,
		type AdminTab,
		adminTabSearch,
		parseAdminTab,
	} from "#lib/admin/tabs.js";
	import { APP_NAME } from "#lib/core/brand.js";
	import { streamed } from "#lib/core/stream.svelte.js";
	import { pageTitle } from "#lib/core/title.svelte.js";
	import { m } from "#lib/i18n/index.js";
	import { resolve } from "$app/paths";
	import { page } from "$app/state";
	import { adminSignOut } from "../../auth/auth.remote.ts";
	import AddonsTab from "./addons-tab.svelte";
	import BackendsTab from "./backends-tab.svelte";
	import DashboardTab from "./dashboard-tab.svelte";
	import MaintenanceCard from "./maintenance-card.svelte";
	import NotificationsTab from "./notifications-tab.svelte";
	import PaymentsTab from "./payments-tab.svelte";
	import SettingsTab from "./settings-tab.svelte";
	import UsersTab from "./users-tab.svelte";
	import VouchersTab from "./vouchers-tab.svelte";

	let { data } = $props();

	const tab = $derived(parseAdminTab(page.url.searchParams.get("tab")));
	const notifications = streamed(() => data.notifications, {
		items: [],
		emailEnabled: false,
	});
	const smtp = streamed(() => data.smtp, null);
	const users = streamed(() => data.users, { users: [], trialDays: 0 });
	const defaultAddons = streamed(() => data.defaultAddons, []);
	const vouchers = streamed(() => data.vouchers, []);
	const payments = streamed(() => data.payments, null);
	const unread = $derived(
		notifications.current.items.filter((item) => !item.read).length,
	);

	const labels: Record<AdminTab, () => string> = {
		dashboard: m.admin_tab_dashboard,
		users: m.admin_tab_users,
		vouchers: m.admin_tab_vouchers,
		payments: m.admin_tab_payments,
		addons: m.admin_tab_addons,
		backends: m.admin_tab_backends,
		notifications: m.admin_tab_notifications,
		settings: m.admin_tab_settings,
	};

	const icons: Record<AdminTab, Component> = {
		dashboard: LayoutDashboardIcon,
		users: UsersIcon,
		vouchers: TicketIcon,
		payments: CreditCardIcon,
		addons: PuzzleIcon,
		backends: ServerIcon,
		notifications: BellIcon,
		settings: SettingsIcon,
	};

	$effect(() => {
		pageTitle.set(`${labels[tab]()} · ${m.admin_dashboard_label()}`);
	});

	// The env var name is code, not copy: split the sentence around it.
	const intro = m.admin_intro({ variable: "\u0000" }).split("\u0000");
</script>

{#snippet navLinks(compact: boolean)}
  {#each ADMIN_TABS as value (value)}
    {@const Icon = icons[value]}
    {@const current = tab === value}
    <a
      href={`${resolve("admin")}${adminTabSearch(value)}`}
      data-sveltekit-replacestate
      data-sveltekit-noscroll
      aria-current={current ? "page" : undefined}
      class="flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors {current
        ? 'bg-primary/12 text-primary'
        : 'text-muted-foreground hover:bg-muted hover:text-foreground'} {compact
        ? 'gap-2'
        : ''}"
    >
      <Icon class="size-4" aria-hidden="true" />
      {labels[value]()}
      {#if value === "notifications" && unread > 0}
        <span
          class="ml-auto rounded-full bg-primary px-1.5 text-xs leading-5 text-primary-foreground tabular-nums"
          aria-hidden="true">{unread}</span
        >
        <span class="sr-only">
          {m.admin_notifications_unread_count({ count: unread })}
        </span>
      {/if}
    </a>
  {/each}
{/snippet}

{#snippet signOutButton(compact: boolean)}
  <!-- One instance per form: the sidebar and the phone header both have one. -->
  <form {...adminSignOut.for(compact ? "compact" : "sidebar")}>
    <button
      type="submit"
      class="flex w-full items-center gap-2 rounded-lg text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground {compact
        ? 'px-2 py-1'
        : 'px-3 py-2'}"
    >
      <LogOutIcon class="size-4" aria-hidden="true" />
      {m.admin_sign_out()}
    </button>
  </form>
{/snippet}

{#snippet logo()}
  <img alt={APP_NAME} src="/logo-text-dark.webp" width={111} height={28} class="dark:hidden" />
  <img alt={APP_NAME} src="/logo-text.webp" width={111} height={28} class="hidden dark:block" />
{/snippet}

<div class="flex min-h-dvh w-full flex-col lg:flex-row">
  <!-- Desktop: a sidebar of its own, apart from the site's shell. -->
  <aside
    class="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r border-foreground/10 bg-card/40 p-4 lg:flex"
  >
    <div class="flex flex-col gap-1 px-3 pt-2">
      {@render logo()}
      <span class="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {m.admin_dashboard_label()}
      </span>
    </div>
    <nav aria-label={m.admin_dashboard_label()} class="flex flex-col gap-1">
      {@render navLinks(false)}
    </nav>
    <div class="mt-auto flex flex-col gap-1 border-t border-foreground/10 pt-3">
      <span class="truncate px-3 pb-1 text-xs text-muted-foreground" title={data.adminEmail}>
        {m.admin_signed_in_as({ name: data.adminEmail })}
      </span>
      <a
        href={data.siteHref}
        class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <ArrowUpRightIcon class="size-4" aria-hidden="true" />
        {m.admin_back()}
      </a>
      {@render signOutButton(false)}
    </div>
  </aside>

  <!-- Phone and tablet: the same nav as a scrolling strip. -->
  <header class="sticky top-0 z-20 flex flex-col gap-3 border-b border-foreground/10 bg-background/90 px-4 pt-4 pb-2 backdrop-blur lg:hidden">
    <div class="flex items-center justify-between gap-4">
      <span class="flex items-center gap-3">
        {@render logo()}
        <span class="text-xs text-muted-foreground">{m.admin_dashboard_label()}</span>
      </span>
      <span class="flex items-center gap-2">
        <a href={data.siteHref} class="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground">
          {m.admin_back()}
        </a>
        {@render signOutButton(true)}
      </span>
    </div>
    <nav aria-label={m.admin_dashboard_label()} class="-mx-4 flex gap-1 overflow-x-auto px-4">
      {@render navLinks(true)}
    </nav>
  </header>

  <main id="main" class="flex min-w-0 flex-1 flex-col gap-6 p-4 sm:p-6 lg:p-8">
    <div class="flex flex-col gap-1">
      <h1 class="text-3xl font-bold tracking-tight">{labels[tab]()}</h1>
      {#if tab === "dashboard"}
        <p class="text-sm text-muted-foreground">
          {intro[0]}<code class="text-xs">NUVIO_ADMIN_EMAILS</code>{intro[1]}
        </p>
      {/if}
    </div>

    {#if tab === "dashboard"}
      <MaintenanceCard current={data.maintenance} />
      <DashboardTab
        overview={data.overview}
        activeDays={data.activeDays}
        signInDays={data.signInDays}
        newAccountDays={data.newAccountDays}
        playDays={data.playDays}
        weeks={data.weeks}
        topTitles={data.topTitles}
      />
    {:else if tab === "users"}
      <UsersTab
        users={users.current.users}
        trialDays={users.current.trialDays}
        ready={users.ready}
        smtpConfigured={smtp.current !== null}
      />
    {:else if tab === "vouchers"}
      <VouchersTab vouchers={vouchers.current} ready={vouchers.ready} />
    {:else if tab === "payments"}
      <PaymentsTab payments={payments.current} ready={payments.ready} />
    {:else if tab === "addons"}
      <AddonsTab addons={defaultAddons.current} ready={defaultAddons.ready} />
    {:else if tab === "backends"}
      <BackendsTab backends={data.backends} builtIn={data.builtIn} />
    {:else if tab === "notifications"}
      <NotificationsTab
        items={notifications.current.items}
        emailEnabled={notifications.current.emailEnabled}
        smtpConfigured={smtp.current !== null}
      />
    {:else}
      <SettingsTab
        locked={data.locked}
        allowlist={data.allowlist}
        admins={data.admins}
        smtp={smtp.current}
        smtpReady={smtp.ready}
      />
    {/if}
  </main>
</div>
