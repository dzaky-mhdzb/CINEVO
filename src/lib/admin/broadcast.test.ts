import { describe, expect, it } from "vitest";
import { emailHtml } from "#lib/notifications/email.js";
import { broadcastContent, broadcastRecipients } from "./broadcast.ts";

const users = [
	{ email: "a@example.com", status: "active" as const },
	{ email: "b@example.com", status: "expired" as const },
	{ email: "c@example.com", status: "suspended" as const },
	{ email: "dzaky@cinevo.local", status: "active" as const },
];

describe("broadcast recipients", () => {
	it("skips suspended accounts and bare-username ones with no mailbox", () => {
		expect(broadcastRecipients(users, "all")).toEqual([
			"a@example.com",
			"b@example.com",
		]);
		expect(broadcastRecipients(users, "active")).toEqual(["a@example.com"]);
		expect(broadcastRecipients(users, "expired")).toEqual(["b@example.com"]);
	});
});

describe("broadcast content", () => {
	it("turns blank lines into paragraphs and keeps single line breaks, escaped", () => {
		const content = broadcastContent({
			subject: "Promo <b>",
			body: "Halo semua,\r\n\r\nDiskon 50%\nsampai Minggu.\n\n  \n<script>",
			site: "https://cinevo.my.id",
			action: "Open CINEVO",
			footnote: "You have an account.",
		});
		expect(content.paragraphs).toEqual([
			"Halo semua,",
			"Diskon 50%\nsampai Minggu.",
			"<script>",
		]);
		expect(content.preview).toBe("Halo semua,");
		expect(content.action).toEqual({
			label: "Open CINEVO",
			url: "https://cinevo.my.id",
		});
		const html = emailHtml(content);
		expect(html).toContain("Diskon 50%<br>sampai Minggu.");
		expect(html).toContain("&lt;script&gt;");
		expect(html).toContain("Promo &lt;b&gt;");
		expect(html).not.toContain("<script>");
	});
});
