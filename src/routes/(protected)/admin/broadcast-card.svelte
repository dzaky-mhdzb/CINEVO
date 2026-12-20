<script lang="ts">
	import LoaderIcon from "@lucide/svelte/icons/loader-circle";
	import MailIcon from "@lucide/svelte/icons/mail";
	import SendIcon from "@lucide/svelte/icons/send";
	import { toast } from "svelte-sonner";
	import {
		BROADCAST_AUDIENCES,
		BROADCAST_BODY_MAX,
		BROADCAST_SUBJECT_MAX,
		type BroadcastAudience,
		type BroadcastOutcome,
		broadcastRecipients,
	} from "#lib/admin/broadcast.js";
	import IconChip from "#lib/admin/icon-chip.svelte";
	import type { ManagedUser } from "#lib/backend/handler.js";
	import { Button } from "#lib/components/ui/button/index.js";
	import * as Card from "#lib/components/ui/card/index.js";
	import * as Dialog from "#lib/components/ui/dialog/index.js";
	import * as Field from "#lib/components/ui/field/index.js";
	import { Input } from "#lib/components/ui/input/index.js";
	import * as Select from "#lib/components/ui/select/index.js";
	import { m } from "#lib/i18n/index.js";
	import type { MailFailure } from "#lib/notifications/smtp.js";
	import type { BroadcastStatus } from "#lib/services/broadcast.service.js";
	import { broadcastStatus, sendBroadcast } from "./broadcast.remote.ts";

	/**
	 * One email to many members: write it, send a test to yourself, then send
	 * it to a group. The sends run on the server; this card follows them.
	 */
	let {
		users,
		smtpConfigured,
	}: { users: ManagedUser[]; smtpConfigured: boolean } = $props();

	const POLL_MS = 2000;

	let audience = $state<BroadcastAudience>("all");
	let subject = $state("");
	let body = $state("");
	let testTo = $state("");
	let busy = $state<"test" | "send" | null>(null);
	let confirming = $state(false);
	let status = $state<BroadcastStatus | null>(null);

	const counts = $derived({
		all: broadcastRecipients(users, "all").length,
		active: broadcastRecipients(users, "active").length,
		expired: broadcastRecipients(users, "expired").length,
	});
	const count = $derived(counts[audience]);
	const audienceLabels: Record<BroadcastAudience, (count: number) => string> = {
		all: (count) => m.admin_broadcast_audience_all({ count }),
		active: (count) => m.admin_broadcast_audience_active({ count }),
		expired: (count) => m.admin_broadcast_audience_expired({ count }),
	};
	const ready = $derived(
		smtpConfigured && subject.trim() !== "" && body.trim() !== "",
	);
	const sending = $derived(status !== null && status.finishedAt === null);

	const failureMessages: Record<MailFailure, () => string> = {
		not_configured: m.admin_smtp_test_not_configured,
		auth: m.admin_smtp_test_auth,
		connection: m.admin_smtp_test_connection,
		timeout: m.admin_smtp_test_timeout,
		rejected: m.admin_smtp_test_rejected,
		unknown: m.admin_smtp_test_unknown,
	};

	function failure(outcome: BroadcastOutcome): string | null {
		if (outcome.ok) {
			return null;
		}
		return "code" in outcome
			? failureMessages[outcome.code]()
			: outcome.message;
	}

	function problem(cause: unknown): string {
		const issue = (cause as { body?: { message?: unknown } } | null)?.body;
		return typeof issue?.message === "string"
			? issue.message
			: m.admin_smtp_test_unknown();
	}

	async function refreshStatus() {
		try {
			const latest = broadcastStatus();
			await latest.refresh();
			status = latest.current ?? null;
		} catch {
			// A hiccup: asked again on the next round.
		}
	}

	// The last broadcast, shown on arrival.
	$effect(() => {
		void refreshStatus();
	});

	// While one sends, its progress.
	$effect(() => {
		if (!sending) {
			return;
		}
		const timer = setInterval(() => void refreshStatus(), POLL_MS);
		return () => clearInterval(timer);
	});

	async function sendTest() {
		busy = "test";
		try {
			const outcome = await sendBroadcast({
				subject,
				body,
				audience,
				testTo,
			});
			const message = failure(outcome);
			if (message) {
				toast.error(message);
			} else if (outcome.ok && outcome.test) {
				toast.success(m.admin_broadcast_test_sent({ email: outcome.to }));
			}
		} catch (cause) {
			toast.error(problem(cause));
		} finally {
			busy = null;
		}
	}

	async function send() {
		busy = "send";
		try {
			const outcome = await sendBroadcast({
				subject,
				body,
				audience,
				testTo: null,
			});
			const message = failure(outcome);
			if (message) {
				toast.error(message);
			} else if (outcome.ok && !outcome.test) {
				toast.success(m.admin_broadcast_started({ count: outcome.total }));
				confirming = false;
				subject = "";
				body = "";
				await refreshStatus();
			}
		} catch (cause) {
			toast.error(problem(cause));
		} finally {
			busy = null;
		}
	}
</script>

<Card.Root class="border border-foreground/10">
  <Card.Header>
    <Card.Title class="flex items-center gap-3"><IconChip icon={MailIcon} />{m.admin_broadcast_title()}</Card.Title>
    <Card.Description>
      {smtpConfigured ? m.admin_broadcast_hint() : m.admin_broadcast_no_smtp()}
    </Card.Description>
  </Card.Header>
  <Card.Content class="flex flex-col gap-4">
    {#if status}
      <p class="rounded-lg border border-foreground/10 bg-muted/30 px-3 py-2 text-sm" role="status">
        {#if status.finishedAt === null}
          <LoaderIcon class="mr-1 inline size-4 animate-spin" aria-hidden="true" />
          {m.admin_broadcast_progress({
            subject: status.subject,
            done: status.sent + status.failed,
            total: status.total,
          })}
        {:else}
          {m.admin_broadcast_done({
            subject: status.subject,
            sent: status.sent,
            failed: status.failed,
          })}
        {/if}
      </p>
    {/if}

    <Field.Field>
      <Field.FieldLabel for="broadcast-audience">{m.admin_broadcast_audience()}</Field.FieldLabel>
      <Select.Root type="single" value={audience} onValueChange={(value) => (audience = value as BroadcastAudience)}>
        <Select.Trigger id="broadcast-audience" class="w-full">
          {audienceLabels[audience](counts[audience])}
        </Select.Trigger>
        <Select.Content>
          {#each BROADCAST_AUDIENCES as option (option)}
            {@const label = audienceLabels[option](counts[option])}
            <Select.Item value={option} {label}>{label}</Select.Item>
          {/each}
        </Select.Content>
      </Select.Root>
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel for="broadcast-subject">{m.admin_broadcast_subject()}</Field.FieldLabel>
      <Input id="broadcast-subject" bind:value={subject} maxlength={BROADCAST_SUBJECT_MAX} autocomplete="off" />
    </Field.Field>

    <Field.Field>
      <Field.FieldLabel for="broadcast-body">{m.admin_broadcast_body()}</Field.FieldLabel>
      <textarea
        id="broadcast-body"
        bind:value={body}
        rows={8}
        maxlength={BROADCAST_BODY_MAX}
        class="w-full rounded-md border border-input bg-transparent p-3 text-sm"
      ></textarea>
      <Field.FieldDescription>{m.admin_broadcast_body_hint()}</Field.FieldDescription>
    </Field.Field>

    <div class="flex flex-wrap items-end gap-2">
      <Field.Field class="min-w-48 flex-1">
        <Field.FieldLabel for="broadcast-test-to">{m.admin_broadcast_test_to()}</Field.FieldLabel>
        <Input
          id="broadcast-test-to"
          type="email"
          bind:value={testTo}
          autocomplete="email"
          placeholder={m.admin_smtp_test_to_placeholder()}
        />
      </Field.Field>
      <Button variant="outline" disabled={!ready || busy !== null} onclick={sendTest}>
        {#if busy === "test"}
          <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />
        {/if}
        {m.admin_broadcast_test()}
      </Button>
      <Button disabled={!ready || busy !== null || sending || count === 0} onclick={() => (confirming = true)}>
        <SendIcon class="size-4" aria-hidden="true" />
        {m.admin_broadcast_send({ count })}
      </Button>
    </div>
  </Card.Content>
</Card.Root>

<Dialog.Root bind:open={confirming}>
  <Dialog.Content class="sm:max-w-md">
    <Dialog.Header>
      <Dialog.Title>{m.admin_broadcast_confirm_title()}</Dialog.Title>
      <Dialog.Description>
        {m.admin_broadcast_confirm_body({ subject: subject.trim(), count })}
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Footer class="gap-2">
      <Button variant="outline" disabled={busy !== null} onclick={() => (confirming = false)}>
        {m.common_cancel()}
      </Button>
      <Button disabled={busy !== null} onclick={send}>
        {#if busy === "send"}
          <LoaderIcon class="size-4 animate-spin" aria-hidden="true" />
        {/if}
        {m.admin_broadcast_confirm()}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
