import { pooledMap } from "#lib/core/pool.js";
import type { MailResult } from "#lib/notifications/smtp.js";
import type { MailMessage } from "#lib/notifications/types.js";
import { type DisposableService, serviceToken } from "./container.ts";
import type { Logger } from "./logger.service.ts";

export const BROADCASTS = serviceToken<BroadcastService>("BroadcastService");

/** Sends at once: enough to move along, few enough for a mail server's limits. */
const CONCURRENCY = 2;

/** One email to many members, as the admin page shows its progress. */
export interface BroadcastStatus {
	subject: string;
	total: number;
	sent: number;
	failed: number;
	startedAt: number;
	/** Null while it is still sending. */
	finishedAt: number | null;
	by: string;
}

export type BroadcastStart =
	| { ok: true; total: number }
	| { ok: false; reason: "busy" | "empty" };

export interface BroadcastDeps {
	mailer: { deliver: (message: MailMessage) => Promise<MailResult> };
	logger: Pick<Logger, "info" | "warn">;
	now?: () => number;
}

/**
 * Emails every chosen member in the background, one broadcast at a time: a
 * request can't wait out hundreds of SMTP sends (the proxy in front gives up
 * first), so the admin page starts one and polls `status()`. Lives as long as
 * the process; a restart drops the rest of a broadcast in flight.
 */
export class BroadcastService implements DisposableService {
	#current: BroadcastStatus | null = null;
	#running: Promise<void> | null = null;
	/** Aborted at shutdown: no send starts after it. */
	readonly #shutdown = new AbortController();
	readonly #now: () => number;

	constructor(private readonly deps: BroadcastDeps) {
		this.#now = deps.now ?? Date.now;
	}

	status(): BroadcastStatus | null {
		return this.#current ? { ...this.#current } : null;
	}

	/**
	 * Starts emailing each address in `to` (deduplicated). `build` makes one
	 * recipient's message and runs after the request has ended, so it must not
	 * translate anything: word the message before calling this.
	 */
	start(
		to: readonly string[],
		subject: string,
		build: (address: string) => MailMessage,
		by: string,
	): BroadcastStart {
		if (this.#running !== null) {
			return { ok: false, reason: "busy" };
		}
		const recipients = [...new Set(to.map((address) => address.trim()))].filter(
			(address) => address !== "",
		);
		if (recipients.length === 0) {
			return { ok: false, reason: "empty" };
		}
		const status: BroadcastStatus = {
			subject,
			total: recipients.length,
			sent: 0,
			failed: 0,
			startedAt: this.#now(),
			finishedAt: null,
			by,
		};
		this.#current = status;
		this.deps.logger.info("Broadcast started", {
			by,
			recipients: recipients.length,
		});
		this.#running = this.#run(recipients, build, status).finally(() => {
			this.#running = null;
		});
		return { ok: true, total: recipients.length };
	}

	async #send(message: MailMessage): Promise<boolean> {
		if (this.#shutdown.signal.aborted) {
			return false;
		}
		try {
			return (await this.deps.mailer.deliver(message)).ok;
		} catch {
			return false;
		}
	}

	async #run(
		recipients: readonly string[],
		build: (address: string) => MailMessage,
		status: BroadcastStatus,
	): Promise<void> {
		await pooledMap(recipients, CONCURRENCY, async (address) => {
			if (await this.#send(build(address))) {
				status.sent += 1;
			} else {
				status.failed += 1;
			}
		});
		status.finishedAt = this.#now();
		this.deps.logger.info("Broadcast finished", {
			by: status.by,
			sent: status.sent,
			failed: status.failed,
		});
	}

	/** Stops starting new sends; resolves once the ones in flight are done. */
	async settle(): Promise<void> {
		this.#shutdown.abort();
		await this.#running;
	}

	dispose(): void {
		this.#shutdown.abort();
	}
}
