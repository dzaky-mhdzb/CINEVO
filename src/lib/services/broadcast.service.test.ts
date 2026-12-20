import { describe, expect, it, vi } from "vitest";
import type { MailResult } from "#lib/notifications/smtp.js";
import type { MailMessage } from "#lib/notifications/types.js";
import { BroadcastService } from "./broadcast.service.ts";

const logger = { info: () => undefined, warn: () => undefined };
const build = (to: string): MailMessage => ({
	to,
	subject: "Hi",
	text: "t",
	html: "h",
});

describe("BroadcastService", () => {
	it("emails each address once in the background and counts the outcome", async () => {
		const deliver = vi.fn(
			async (message: MailMessage): Promise<MailResult> =>
				message.to === "bad@example.com"
					? { ok: false, code: "rejected" }
					: { ok: true },
		);
		const broadcasts = new BroadcastService({ mailer: { deliver }, logger });
		expect(broadcasts.status()).toBeNull();
		expect(
			broadcasts.start(
				["a@example.com", "bad@example.com", "a@example.com", " "],
				"Hi",
				build,
				"admin@example.com",
			),
		).toEqual({ ok: true, total: 2 });
		// One at a time.
		expect(broadcasts.start(["c@example.com"], "Hi", build, "x")).toEqual({
			ok: false,
			reason: "busy",
		});
		await broadcasts.settle();
		expect(deliver).toHaveBeenCalledTimes(2);
		expect(broadcasts.status()).toMatchObject({
			subject: "Hi",
			total: 2,
			sent: 1,
			failed: 1,
			by: "admin@example.com",
		});
		expect(broadcasts.status()?.finishedAt).not.toBeNull();
	});

	it("refuses an empty list, and counts a throwing send as failed", async () => {
		const deliver = vi.fn(async (): Promise<MailResult> => {
			throw new Error("boom");
		});
		const broadcasts = new BroadcastService({ mailer: { deliver }, logger });
		expect(broadcasts.start([], "Hi", build, "x")).toEqual({
			ok: false,
			reason: "empty",
		});
		broadcasts.start(["a@example.com"], "Hi", build, "x");
		await broadcasts.settle();
		expect(broadcasts.status()).toMatchObject({ sent: 0, failed: 1 });
	});
});
