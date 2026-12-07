import {
	createHash,
	createPrivateKey,
	createPublicKey,
	createSign,
	generateKeyPairSync,
	randomInt,
} from "node:crypto";

/**
 * BinderPay's SNAP API, the parts CINEVO uses: a Payment Link (BinderPay's
 * hosted checkout, where the buyer picks QRIS or a bank VA) and its status.
 * Every request is signed with the merchant's RSA key; no access token.
 */

export const BINDERPAY_BASE = {
	sandbox: "https://api-sandbox.binderpay.id",
	production: "https://api.binderpay.id",
} as const;

const PAYMENT_LINKS = "/v1.0/payment-links";
// Payment Link calls name the client, not a bank.
const CHANNEL_ID = "WEB";

export interface BinderPayConfig {
	partnerId: string;
	/** The merchant's RSA private key, PEM. */
	privateKey: string;
	production: boolean;
}

/** The part of `fetch` the client uses: a plain function, easy to fake. */
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export type LinkStatus = "pending" | "paid" | "expired" | "cancelled";

export class BinderPayError extends Error {
	constructor(
		message: string,
		readonly status: number,
		readonly code: string | null,
	) {
		super(message);
		this.name = "BinderPayError";
	}
}

/** `2024-07-16T12:11:14+07:00`: Jakarta time, no milliseconds, as SNAP wants. */
export function jakartaTimestamp(date: Date): string {
	const shifted = new Date(date.getTime() + 7 * 60 * 60 * 1000);
	return `${shifted.toISOString().replace(/\.\d{3}Z$/, "")}+07:00`;
}

/** `METHOD:path:hex(sha256(body)):timestamp`, the string SNAP signs. */
export function stringToSign(
	method: string,
	path: string,
	body: string,
	timestamp: string,
): string {
	const hashed = createHash("sha256").update(body, "utf8").digest("hex");
	return [method.toUpperCase(), path, hashed, timestamp].join(":");
}

/** Numeric and unique for the day: SNAP refuses an `X-EXTERNAL-ID` used twice in a day. */
function externalId(): string {
	return `${Date.now()}${String(randomInt(1_000_000)).padStart(6, "0")}`;
}

/** What one request signs: its method, path and exact body. */
export interface SignedRequest {
	method: string;
	path: string;
	body: string;
}

/** The headers for one signed request. */
export function signedHeaders(
	config: BinderPayConfig,
	{ method, path, body }: SignedRequest,
	now: Date = new Date(),
): Record<string, string> {
	const timestamp = jakartaTimestamp(now);
	const signer = createSign("RSA-SHA256");
	signer.update(stringToSign(method, path, body, timestamp), "utf8");
	return {
		"content-type": "application/json",
		"x-timestamp": timestamp,
		"x-signature": signer.sign(config.privateKey, "base64"),
		"x-partner-id": config.partnerId,
		"x-external-id": externalId(),
		"channel-id": CHANNEL_ID,
	};
}

interface SnapAnswer {
	responseCode?: string;
	responseMessage?: string;
	data?: Record<string, unknown>;
}

/**
 * A body as BinderPay's own SDK writes it (PHP's `json_encode` with
 * `JSON_UNESCAPED_SLASHES`): minified, slashes as they are, and every
 * non-ASCII character as a `\uXXXX` escape. The gateway checks the signature
 * against that form, so a raw `·` in a title fails as an invalid signature.
 */
export function snapJson(payload: unknown): string {
	return JSON.stringify(payload).replace(
		/[\u0080-￿]/g,
		(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

interface ApiRequest {
	method: "GET" | "POST";
	path: string;
	/** The JSON body; null for a GET. */
	payload: Record<string, unknown> | null;
	/** What a body-less request signs in place of a body. */
	emptyBody?: string;
}

/**
 * BinderPay accepts an `X-TIMESTAMP` within about five minutes of its own
 * clock, and that clock can be off (the sandbox's ran six minutes slow): a
 * correct "now" then reads as its future and is refused as expired. Such a
 * refusal is retried with the timestamp shifted by these steps (four minutes
 * apart, so one lands inside a ten-minute window), and the shift that works
 * is kept for the process.
 */
const CLOCK_SHIFTS_MS = [0, -4, -8, -12, 4, 8, 12].map((m) => m * 60_000);
let clockShiftMs = 0;

/** The clock shift BinderPay's last accepted request needed, in ms (0 when its clock agrees). */
export function binderPayClockShift(): number {
	return clockShiftMs;
}

/** Test hook: forget the learned shift. */
export function resetBinderPayClockShift(): void {
	clockShiftMs = 0;
}

function timestampRefused(status: number, answer: SnapAnswer): boolean {
	const message = answer.responseMessage ?? "";
	return (
		status === 401 && /timestamp/i.test(message) && /expired/i.test(message)
	);
}

async function call(
	config: BinderPayConfig,
	fetchFn: Fetch,
	{ method, path, payload, emptyBody = "" }: ApiRequest,
): Promise<Record<string, unknown>> {
	const body = payload === null ? emptyBody : snapJson(payload);
	const send = async (shiftMs: number) => {
		const response = await fetchFn(
			`${config.production ? BINDERPAY_BASE.production : BINDERPAY_BASE.sandbox}${path}`,
			{
				method,
				headers: signedHeaders(
					config,
					{ method, path, body },
					new Date(Date.now() + shiftMs),
				),
				body: payload === null ? undefined : body,
				signal: AbortSignal.timeout(15_000),
			},
		);
		const answer = (await response.json().catch(() => ({}))) as SnapAnswer;
		return { response, answer };
	};

	// The learned shift first, then the others: a refused timestamp created
	// nothing on BinderPay's side, so trying again is safe.
	const shifts = [
		clockShiftMs,
		...CLOCK_SHIFTS_MS.filter((shift) => shift !== clockShiftMs),
	];
	let result = await send(shifts[0] ?? 0);
	for (const shift of shifts.slice(1)) {
		if (!timestampRefused(result.response.status, result.answer)) {
			break;
		}
		// biome-ignore lint/performance/noAwaitInLoops: each try depends on the last answer
		result = await send(shift);
		if (!timestampRefused(result.response.status, result.answer)) {
			clockShiftMs = shift;
		}
	}

	const { response, answer } = result;
	if (!(response.ok && answer.data && typeof answer.data === "object")) {
		throw new BinderPayError(
			answer.responseMessage ?? `HTTP ${response.status}`,
			response.status,
			answer.responseCode ?? null,
		);
	}
	return answer.data;
}

export interface PaymentLinkInput {
	/** Our order id, echoed back in the webhook. */
	orderId: string;
	title: string;
	amount: number;
	email: string;
	/** Where BinderPay sends the buyer once they paid. */
	redirectUrl: string;
	/** Where BinderPay posts the payment, for this link. */
	callbackUrl: string;
	expiryMinutes: number;
}

/** A hosted checkout for one order: send the buyer to `paymentUrl`. */
export async function createPaymentLink(
	config: BinderPayConfig,
	fetchFn: Fetch,
	input: PaymentLinkInput,
): Promise<{ linkId: string; paymentUrl: string }> {
	const data = await call(config, fetchFn, {
		method: "POST",
		path: PAYMENT_LINKS,
		payload: {
			external_id: input.orderId,
			title: input.title,
			amount: input.amount,
			customer: { email: input.email },
			expiry_minutes: input.expiryMinutes,
			redirect_url: input.redirectUrl,
			callback_url: input.callbackUrl,
		},
	});
	const linkId = data.link_id;
	const paymentUrl = data.payment_url;
	if (
		!(
			typeof linkId === "string" &&
			typeof paymentUrl === "string" &&
			paymentUrl.startsWith("https://")
		)
	) {
		throw new BinderPayError("No payment URL in the answer", 502, null);
	}
	return { linkId, paymentUrl };
}

export function linkStatusOf(value: unknown): LinkStatus | null {
	return value === "pending" ||
		value === "paid" ||
		value === "expired" ||
		value === "cancelled"
		? value
		: null;
}

/**
 * The body SNAP hashes for a GET (it has none) isn't documented: an empty
 * string, else `{}`. Whichever the gateway takes is kept for the process.
 */
let getBody: "" | "{}" | null = null;

/** A link's status, asked of BinderPay itself: what a webhook is checked against. */
export async function paymentLinkStatus(
	config: BinderPayConfig,
	fetchFn: Fetch,
	linkId: string,
): Promise<{ status: LinkStatus; amount: number | null }> {
	const path = `${PAYMENT_LINKS}/${encodeURIComponent(linkId)}`;
	const read = async (empty: "" | "{}") => {
		const data = await call(config, fetchFn, {
			method: "GET",
			path,
			payload: null,
			emptyBody: empty,
		});
		getBody = empty;
		return data;
	};
	let data: Record<string, unknown>;
	if (getBody !== null) {
		data = await read(getBody);
	} else {
		try {
			data = await read("");
		} catch (error) {
			if (!(error instanceof BinderPayError && error.status === 401)) {
				throw error;
			}
			data = await read("{}");
		}
	}
	const status = linkStatusOf(data.status);
	if (status === null) {
		throw new BinderPayError("Unknown link status", 502, null);
	}
	const amount = Number(data.amount);
	return { status, amount: Number.isFinite(amount) ? amount : null };
}

/** Which order a webhook is about: a Payment Link's own fields, if any. */
export function webhookReference(body: unknown): {
	linkId: string | null;
	orderId: string | null;
} {
	const record = (body ?? {}) as Record<string, unknown>;
	const text = (value: unknown) =>
		typeof value === "string" && value.length > 0 && value.length <= 100
			? value
			: null;
	return {
		linkId: text(record.link_id),
		orderId: text(record.external_id),
	};
}

/** What the gateway expects back from a webhook, whatever it carried. */
export const WEBHOOK_ACK = {
	responseCode: "2005200",
	responseMessage: "Successful",
} as const;

/** A fresh 2048-bit RSA pair, PEM: the private half stays here, the public goes to BinderPay. */
export function generateMerchantKeys(): {
	privateKey: string;
	publicKey: string;
} {
	const { privateKey, publicKey } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
		publicKeyEncoding: { type: "spki", format: "pem" },
		privateKeyEncoding: { type: "pkcs8", format: "pem" },
	});
	return { privateKey, publicKey };
}

/** The public half of a pasted private key, or null when it isn't an RSA private key. */
export function publicKeyOf(privateKey: string): string | null {
	try {
		const key = createPrivateKey(privateKey);
		if (key.asymmetricKeyType !== "rsa") {
			return null;
		}
		return createPublicKey(key)
			.export({ type: "spki", format: "pem" })
			.toString();
	} catch {
		return null;
	}
}
