import { createHash, createVerify } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	binderPayClockShift,
	cancelQris,
	createQris,
	type Fetch,
	generateMerchantKeys,
	jakartaTimestamp,
	paymentLinkStatus,
	publicKeyOf,
	qrisStatus,
	qrisStatusOf,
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

const QR = "00020101021226670016COM.NOBUBANK.WWW";

function generated(extra: Record<string, unknown> = {}): Response {
	return answer(200, {
		responseCode: "2004700",
		responseMessage: "Success",
		partnerReferenceNo: "CNV-1",
		qrContent: QR,
		amount: { value: "14098.00", currency: "IDR" },
		feeAmount: { value: "98.00", currency: "IDR" },
		additionalInfo: {
			contractId: "ci-1",
			expiredAt: "2026-12-20T12:30:00+07:00",
			isStatic: false,
		},
		...extra,
	});
}

const qrisInput = {
	orderId: "CNV-1",
	amount: 14_000,
	expiresAt: new Date("2026-12-20T05:30:00Z"),
	description: "CINEVO 7 days CNV-1",
};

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
			{ method: "post", path: "/v1.0/payment-links", body, channel: "WEB" },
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
		const fetchFn = vi.fn<Fetch>(async () => generated());
		await createQris(config, fetchFn, {
			...qrisInput,
			description: "CINEVO · 1 day",
		});
		const init = fetchFn.mock.calls[0]?.[1] as RequestInit;
		const headers = init.headers as Record<string, string>;
		const sent = init.body as string;
		expect(sent).toContain("CINEVO \\u00b7 1 day");
		expect(headers["channel-id"]).toBe("QRIS");
		const verifier = createVerify("RSA-SHA256");
		verifier.update(
			stringToSign(
				"POST",
				"/v1.0/qr/qr-mpm-generate",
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

describe("QRIS", () => {
	it("makes a dynamic code on the sandbox, to draw on our own page", async () => {
		const fetchFn = vi.fn<Fetch>(async () => generated());
		await expect(createQris(config, fetchFn, qrisInput)).resolves.toEqual({
			contractId: "ci-1",
			qrContent: QR,
			amount: 14_098,
			expiresAt: Date.parse("2026-12-20T05:30:00Z"),
		});
		const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
		expect(url).toBe(
			"https://api-sandbox.binderpay.id/v1.0/qr/qr-mpm-generate",
		);
		expect(JSON.parse(init.body as string)).toEqual({
			partnerReferenceNo: "CNV-1",
			amount: { value: "14000.00", currency: "IDR" },
			validityPeriod: "2026-12-20T12:30:00+07:00",
			additionalInfo: { isStatic: false, description: "CINEVO 7 days CNV-1" },
		});
	});

	it("refuses an answer with no code, or a refusal code under HTTP 200", async () => {
		await expect(
			createQris(
				config,
				vi.fn<Fetch>(async () => generated({ qrContent: "" })),
				qrisInput,
			),
		).rejects.toMatchObject({ status: 502 });
		await expect(
			createQris(
				config,
				vi.fn<Fetch>(async () =>
					answer(200, {
						responseCode: "4094701",
						responseMessage: "Duplicate partnerReferenceNo",
					}),
				),
				qrisInput,
			),
		).rejects.toMatchObject({ code: "4094701" });
	});

	it("reads a code's status and cancels it", async () => {
		const fetchFn = vi.fn<Fetch>(async (url) =>
			String(url).endsWith("/qr-mpm-query")
				? answer(200, {
						responseCode: "2005100",
						latestTransactionStatus: "00",
						amount: { value: "14098.00", currency: "IDR" },
					})
				: answer(200, { responseCode: "2007700" }),
		);
		const reference = { orderId: "CNV-1", contractId: "ci-1" };
		await expect(qrisStatus(config, fetchFn, reference)).resolves.toEqual({
			status: "paid",
			amount: 14_098,
		});
		expect(JSON.parse(fetchFn.mock.calls[0]?.[1]?.body as string)).toEqual({
			originalPartnerReferenceNo: "CNV-1",
			serviceCode: "47",
			additionalInfo: { contractId: "ci-1" },
		});
		await cancelQris(config, fetchFn, reference);
		expect(fetchFn.mock.calls[1]?.[0]).toBe(
			"https://api-sandbox.binderpay.id/v1.0/qr/qr-mpm-cancel",
		);
		expect(qrisStatusOf("01")).toBe("pending");
		expect(qrisStatusOf("07")).toBe("pending");
		expect(qrisStatusOf("05")).toBe("cancelled");
		expect(qrisStatusOf("06")).toBe("cancelled");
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
					responseCode: "4014700",
					responseMessage: "Timestamp expired",
				});
			}
			return generated();
		});

		await expect(createQris(config, fetchFn, qrisInput)).resolves.toMatchObject(
			{ contractId: "ci-1" },
		);
		expect(fetchFn).toHaveBeenCalledTimes(2);
		expect(binderPayClockShift()).toBe(-4 * 60_000);
		// Every try is still Jakarta time to the second.
		for (const stamp of stamps) {
			expect(stamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+07:00$/);
		}

		// The next call goes straight to the shift that worked.
		await createQris(config, fetchFn, qrisInput);
		expect(fetchFn).toHaveBeenCalledTimes(3);
	});

	it("gives up on a timestamp no shift fixes", async () => {
		const fetchFn = vi.fn<Fetch>(async () =>
			answer(401, {
				responseCode: "4014700",
				responseMessage: "Timestamp expired",
			}),
		);
		await expect(createQris(config, fetchFn, qrisInput)).rejects.toMatchObject({
			status: 401,
			code: "4014700",
		});
		expect(fetchFn).toHaveBeenCalledTimes(7);
		expect(binderPayClockShift()).toBe(0);
	});

	it("takes the order and contract ids from a QRIS callback", () => {
		expect(
			webhookReference({
				originalReferenceNo: "38740",
				originalPartnerReferenceNo: "CNV-1",
				latestTransactionStatus: "00",
				additionalInfo: { channel: "QRIS", contractId: "ci-1" },
			}),
		).toEqual({ linkId: "ci-1", orderId: "CNV-1" });
	});
});

describe("payment links (older orders)", () => {
	it("reads a link's status, retrying a GET signed over `{}` when the empty body is refused", async () => {
		const hashed: string[] = [];
		const fetchFn = vi.fn<Fetch>(async (_url, init) => {
			const signature = (init.headers as Record<string, string>)["x-signature"];
			const stamp = (init.headers as Record<string, string>)[
				"x-timestamp"
			] as string;
			expect((init.headers as Record<string, string>)["channel-id"]).toBe(
				"WEB",
			);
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
