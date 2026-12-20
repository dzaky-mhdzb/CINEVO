import {
	createHash,
	createPrivateKey,
	createPublicKey,
	createSign,
	generateKeyPairSync,
	randomInt,
} from "node:crypto";

/**
 * BinderPay's SNAP API, the parts CINEVO uses: a dynamic QRIS code shown on
 * our own page (generate, query, cancel), plus the status of the hosted
 * Payment Links older orders were opened with. Every request is signed with
 * the merchant's RSA key; no access token.
 */

export const BINDERPAY_BASE = {
	sandbox: "https://api-sandbox.binderpay.id",
	production: "https://api.binderpay.id",
} as const;

const PAYMENT_LINKS = "/v1.0/payment-links";
const QRIS_GENERATE = "/v1.0/qr/qr-mpm-generate";
const QRIS_QUERY = "/v1.0/qr/qr-mpm-query";
const QRIS_CANCEL = "/v1.0/qr/qr-mpm-cancel";
/** `CHANNEL-ID`: Payment Link calls name the client, QRIS calls the channel. */
type Channel = "WEB" | "QRIS";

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
	channel?: Channel;
}

/** The headers for one signed request. */
export function signedHeaders(
	config: BinderPayConfig,
	{ method, path, body, channel = "QRIS" }: SignedRequest,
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
		"channel-id": channel,
	};
}

interface SnapAnswer {
	responseCode?: string;
	responseMessage?: string;
	data?: Record<string, unknown>;
	[field: string]: unknown;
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
	channel: Channel;
	/**
	 * Where the answer's fields are: Payment Links nest them under `data`,
	 * the SNAP QRIS services put them at the top level.
	 */
	fields: "data" | "top";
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
	{ method, path, payload, emptyBody = "", channel, fields }: ApiRequest,
): Promise<Record<string, unknown>> {
	const body = payload === null ? emptyBody : snapJson(payload);
	const send = async (shiftMs: number) => {
		const response = await fetchFn(
			`${config.production ? BINDERPAY_BASE.production : BINDERPAY_BASE.sandbox}${path}`,
			{
				method,
				headers: signedHeaders(
					config,
					{ method, path, body, channel },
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
	const data = fields === "data" ? answer.data : answer;
	// SNAP answers `2xxSSCC`: anything else is a refusal, whatever the HTTP status.
	const refused =
		fields === "top" &&
		!(
			typeof answer.responseCode === "string" &&
			answer.responseCode.startsWith("2")
		);
	if (!(response.ok && data && typeof data === "object") || refused) {
		throw new BinderPayError(
			answer.responseMessage ?? `HTTP ${response.status}`,
			response.status,
			answer.responseCode ?? null,
		);
	}
	return data;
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
			channel: "WEB",
			fields: "data",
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

/**
 * Which order a webhook is about. A QRIS callback names our order as
 * `originalPartnerReferenceNo` and BinderPay's as `additionalInfo.contractId`;
 * a Payment Link's (older orders) as `external_id` and `link_id`.
 */
export function webhookReference(body: unknown): {
	linkId: string | null;
	orderId: string | null;
} {
	const record = (body ?? {}) as Record<string, unknown>;
	const info = (
		record.additionalInfo && typeof record.additionalInfo === "object"
			? record.additionalInfo
			: {}
	) as Record<string, unknown>;
	const text = (value: unknown) =>
		typeof value === "string" && value.length > 0 && value.length <= 100
			? value
			: null;
	return {
		linkId: text(info.contractId) ?? text(record.link_id),
		orderId:
			text(record.originalPartnerReferenceNo) ?? text(record.external_id),
	};
}

/** `14000` → `"14000.00"`: SNAP amounts are strings with two decimals. */
function snapAmount(amount: number): { value: string; currency: "IDR" } {
	return { value: amount.toFixed(2), currency: "IDR" };
}

function amountOf(value: unknown): number | null {
	const record = (value ?? {}) as Record<string, unknown>;
	const amount = Number(record.value);
	return Number.isFinite(amount) ? amount : null;
}

export interface QrisInput {
	/** Our order id: QRIS's `partnerReferenceNo`, `[A-Za-z0-9_-]{5,50}`. */
	orderId: string;
	amount: number;
	/** When the code stops being payable. */
	expiresAt: Date;
	/** Shown in BinderPay's dashboard. ASCII; at most 255 characters. */
	description: string;
}

export interface Qris {
	/** BinderPay's id for the code: the status and cancel calls need it. */
	contractId: string;
	/** The EMV QRIS payload: what the QR code encodes. */
	qrContent: string;
	/** What the buyer pays, BinderPay's fee included when it adds one. */
	amount: number;
	/** When the code stops being payable, unix ms. */
	expiresAt: number;
}

/** A dynamic QRIS code for one order, to draw on our own page. */
export async function createQris(
	config: BinderPayConfig,
	fetchFn: Fetch,
	input: QrisInput,
): Promise<Qris> {
	const data = await call(config, fetchFn, {
		method: "POST",
		path: QRIS_GENERATE,
		channel: "QRIS",
		fields: "top",
		payload: {
			partnerReferenceNo: input.orderId,
			amount: snapAmount(input.amount),
			validityPeriod: jakartaTimestamp(input.expiresAt),
			additionalInfo: {
				isStatic: false,
				description: input.description.slice(0, 255),
			},
		},
	});
	const info = (data.additionalInfo ?? {}) as Record<string, unknown>;
	const contractId = info.contractId;
	const qrContent = data.qrContent;
	if (
		!(
			typeof contractId === "string" &&
			contractId.length > 0 &&
			typeof qrContent === "string" &&
			qrContent.startsWith("000201")
		)
	) {
		throw new BinderPayError("No QRIS code in the answer", 502, null);
	}
	const expiry =
		typeof info.expiredAt === "string"
			? Date.parse(info.expiredAt)
			: Number.NaN;
	return {
		contractId,
		qrContent,
		amount: amountOf(data.amount) ?? input.amount,
		expiresAt: Number.isFinite(expiry) ? expiry : input.expiresAt.getTime(),
	};
}

/**
 * A QRIS code's state: `00` paid; `05` cancelled and `06` failed are final;
 * `01`-`03` (initiated, paying, pending) and `07` (not found yet) still wait.
 */
export type QrisStatus = "pending" | "paid" | "cancelled";

export function qrisStatusOf(code: unknown): QrisStatus {
	if (code === "00") {
		return "paid";
	}
	if (code === "05" || code === "06" || code === "04") {
		return "cancelled";
	}
	return "pending";
}

/** A QRIS code's status, asked of BinderPay itself: what a callback is checked against. */
export async function qrisStatus(
	config: BinderPayConfig,
	fetchFn: Fetch,
	reference: { orderId: string; contractId: string },
): Promise<{ status: QrisStatus; amount: number | null }> {
	const data = await call(config, fetchFn, {
		method: "POST",
		path: QRIS_QUERY,
		channel: "QRIS",
		fields: "top",
		payload: {
			originalPartnerReferenceNo: reference.orderId,
			serviceCode: "47",
			additionalInfo: { contractId: reference.contractId },
		},
	});
	return {
		status: qrisStatusOf(data.latestTransactionStatus),
		amount: amountOf(data.amount),
	};
}

/** Withdraws an unpaid code, so it can't be paid after we gave up on it. */
export async function cancelQris(
	config: BinderPayConfig,
	fetchFn: Fetch,
	reference: { orderId: string; contractId: string },
): Promise<void> {
	await call(config, fetchFn, {
		method: "POST",
		path: QRIS_CANCEL,
		channel: "QRIS",
		fields: "top",
		payload: {
			originalPartnerReferenceNo: reference.orderId,
			reason: "expired",
			additionalInfo: { contractId: reference.contractId },
		},
	});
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
