import { createHash, createVerify } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	binderPayClockShift,
	createPaymentLink,
	type Fetch,
	generateMerchantKeys,
	jakartaTimestamp,
	paymentLinkStatus,
	publicKeyOf,
	resetBinderPayClockShift,
	signedHeaders,
	snapJson,
	stringToSign,
	webhookReference,
} from "./binderpay.ts";

const keys = generateMerchantKeys();
const config = {
	partnerId: "BP966522",
	privateKey: keys.privateKey,
	production: false,
};

beforeEach(() => {
	resetBinderPayClockShift();
});

function answer(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), { status });
}

describe("BinderPay signing", () => {
	it("stamps Jakarta time without milliseconds", () => {
		expect(jakartaTimestamp(new Date("2024-07-16T05:11:14.250Z"))).toBe(
			"2024-07-16T12:11:14+07:00",
		);
	});

	it("signs METHOD:path:sha256(body):timestamp with the merchant key", () => {
		const body = '{"a":1}';
		const now = new Date("2024-07-16T05:11:14Z");
		const headers = signedHeaders(
			config,
			{ method: "post", path: "/v1.0/payment-links", body },
			now,
		);
		const expected = stringToSign(
			"POST",
			"/v1.0/payment-links",
			body,
			"2024-07-16T12:11:14+07:00",
		);
		expect(expected).toBe(
			`POST:/v1.0/payment-links:${createHash("sha256").update(body).digest("hex")}:2024-07-16T12:11:14+07:00`,
		);
		const verifier = createVerify("RSA-SHA256");
		verifier.update(expected);
		expect(
			verifier.verify(
				keys.publicKey,
				headers["x-signature"] as string,
				"base64",
			),
		).toBe(true);
		expect(headers["x-partner-id"]).toBe("BP966522");
		expect(headers["channel-id"]).toBe("WEB");
		expect(headers["x-external-id"]).toMatch(/^\d{19}$/);
	});

	it("derives the public key, and refuses what isn't an RSA private key", () => {
		expect(publicKeyOf(keys.privateKey)).toBe(keys.publicKey);
		expect(publicKeyOf(keys.publicKey)).toBeNull();
		expect(publicKeyOf("hello")).toBeNull();
	});
});

describe("request bodies", () => {
	it("are written as PHP's json_encode with unescaped slashes writes them", () => {
		expect(
			snapJson({
				title: "CINEVO · 1 day",
				url: "https://cinevo.my.id/account?order=CNV-1",
				amount: 2000,
				note: "é😀",
			}),
		).toBe(
			'{"title":"CINEVO \\u00b7 1 day","url":"https://cinevo.my.id/account?order=CNV-1","amount":2000,"note":"\\u00e9\\ud83d\\ude00"}',
		);
	});

	it("are signed exactly as sent", async () => {
		const fetchFn = vi.fn<Fetch>(async () =>
			answer(200, {
				data: { link_id: "PL-3", payment_url: "https://binderpay.id/pay/PL-3" },
			}),
		);
		await createPaymentLink(config, fetchFn, {
			orderId: "CNV-3",
			title: "CINEVO · 1 day",
			amount: 2000,
			email: "a@b.c",
			redirectUrl: "https://x/",
			callbackUrl: "https://x/",
			expiryMinutes: 60,
		});
		const init = fetchFn.mock.calls[0]?.[1] as RequestInit;
		const headers = init.headers as Record<string, string>;
		const sent = init.body as string;
		expect(sent).toContain("CINEVO \\u00b7 1 day");
		const verifier = createVerify("RSA-SHA256");
		verifier.update(
			stringToSign(
				"POST",
				"/v1.0/payment-links",
				sent,
				headers["x-timestamp"] as string,
			),
		);
		expect(
			verifier.verify(
				keys.publicKey,
				headers["x-signature"] as string,
				"base64",
			),
		).toBe(true);
	});
});

describe("payment links", () => {
	it("creates a hosted checkout on the sandbox", async () => {
		const fetchFn = vi.fn<Fetch>(async () =>
			answer(200, {
				responseCode: "2006000",
				data: { link_id: "PL-1", payment_url: "https://binderpay.id/pay/PL-1" },
			}),
		);
		const link = await createPaymentLink(config, fetchFn, {
			orderId: "CNV-1",
			title: "CINEVO · 7 days",
			amount: 14_000,
			email: "buyer@example.com",
			redirectUrl: "https://cinevo.my.id/account?order=CNV-1",
			callbackUrl: "https://cinevo.my.id/api/payments/binderpay",
			expiryMinutes: 60,
		});
		expect(link).toEqual({
			linkId: "PL-1",
			paymentUrl: "https://binderpay.id/pay/PL-1",
		});
		const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://api-sandbox.binderpay.id/v1.0/payment-links");
		expect(JSON.parse(init.body as string)).toMatchObject({
			external_id: "CNV-1",
			amount: 14_000,
			customer: { email: "buyer@example.com" },
			callback_url: "https://cinevo.my.id/api/payments/binderpay",
		});
	});

	it("finds and keeps the shift a slow gateway clock needs", async () => {
		// The sandbox's clock ran six minutes slow, with a five-minute window.
		const gatewayNow = () => Date.now() - 6 * 60_000;
		const stamps: string[] = [];
		const fetchFn = vi.fn<Fetch>(async (_url, init) => {
			const stamp = (init.headers as Record<string, string>)[
				"x-timestamp"
			] as string;
			stamps.push(stamp);
			if (Math.abs(new Date(stamp).getTime() - gatewayNow()) > 5 * 60_000) {
				return answer(401, {
					responseCode: "4016000",
					responseMessage: "Timestamp expired",
				});
			}
			return answer(200, {
				responseCode: "2006000",
				data: { link_id: "PL-7", payment_url: "https://binderpay.id/pay/PL-7" },
			});
		});
		const input = {
			orderId: "CNV-7",
			title: "x",
			amount: 2000,
			email: "a@b.c",
			redirectUrl: "https://x/",
			callbackUrl: "https://x/",
			expiryMinutes: 60,
		};

		await expect(createPaymentLink(config, fetchFn, input)).resolves.toEqual({
			linkId: "PL-7",
			paymentUrl: "https://binderpay.id/pay/PL-7",
		});
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(binderPayClockShift()).toBe(-4 * 60_000);
		// Every try is still Jakarta time to the second.
		for (const stamp of stamps) {
			expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
		}

		// The next call goes straight to the shift that worked.
		await createPaymentLink(config, fetchFn, input);
		expect(fetchFn).toHaveBeenCalledTimes(3);
	});

	it("gives up on a timestamp no shift fixes", async () => {
		const fetchFn = vi.fn<Fetch>(async () =>
			answer(401, {
				responseCode: "4016000",
				responseMessage: "Timestamp expired",
			}),
		);
		await expect(
			createPaymentLink(config, fetchFn, {
				orderId: "CNV-8",
				title: "x",
				amount: 2000,
				email: "a@b.c",
				redirectUrl: "https://x/",
				callbackUrl: "https://x/",
				expiryMinutes: 60,
			}),
		).rejects.toMatchObject({ status: 401, code: "4016000" });
		expect(fetchFn).toHaveBeenCalledTimes(7);
		expect(binderPayClockShift()).toBe(0);
	});

	it("throws on a refusal, with the gateway's code", async () => {
		const fetchFn = vi.fn<Fetch>(async () =>
			answer(401, {
				responseCode: "4012700",
				responseMessage: "Invalid signature",
			}),
		);
		await expect(
			createPaymentLink(config, fetchFn, {
				orderId: "CNV-2",
				title: "x",
				amount: 2000,
				email: "a@b.c",
				redirectUrl: "https://x/",
				callbackUrl: "https://x/",
				expiryMinutes: 60,
			}),
		).rejects.toMatchObject({ status: 401, code: "4012700" });
	});

	it("reads a link's status, retrying a GET signed over `{}` when the empty body is refused", async () => {
		const hashed: string[] = [];
		const fetchFn = vi.fn<Fetch>(async (_url, init) => {
			const signature = (init.headers as Record<string, string>)["x-signature"];
			const stamp = (init.headers as Record<string, string>)[
				"x-timestamp"
			] as string;
			for (const body of ["", "{}"]) {
				const verifier = createVerify("RSA-SHA256");
				verifier.update(
					stringToSign("GET", "/v1.0/payment-links/PL-1", body, stamp),
				);
				if (verifier.verify(keys.publicKey, signature as string, "base64")) {
					hashed.push(body);
				}
			}
			return hashed.at(-1) === "{}"
				? answer(200, { data: { status: "paid", amount: 14_000 } })
				: answer(401, { responseCode: "4012700" });
		});
		await expect(paymentLinkStatus(config, fetchFn, "PL-1")).resolves.toEqual({
			status: "paid",
			amount: 14_000,
		});
		expect(hashed).toEqual(["", "{}"]);
		// Remembered: the next check signs over `{}` straight away.
		await paymentLinkStatus(config, fetchFn, "PL-1");
		expect(hashed).toEqual(["", "{}", "{}"]);
	});

	it("takes only the link and order ids from a webhook", () => {
		expect(
			webhookReference({
				event: "payment.completed",
				link_id: "PL-1",
				external_id: "CNV-1",
				status: "paid",
			}),
		).toEqual({ linkId: "PL-1", orderId: "CNV-1" });
		expect(webhookReference(null)).toEqual({ linkId: null, orderId: null });
		expect(webhookReference({ link_id: 5 })).toEqual({
			linkId: null,
			orderId: null,
		});
	});
});
