import { json } from "@sveltejs/kit";
import { WEBHOOK_ACK, webhookReference } from "#lib/payments/binderpay.js";
import { PAYMENTS } from "#lib/services/payments.service.js";
import type { RequestHandler } from "./$types";

const MAX_BODY = 64 * 1024;

/**
 * BinderPay's webhook: the QRIS callback (set as the project's callback URL in
 * BinderPay's dashboard), and the Payment Link one older orders were opened
 * with. Public (the gateway has no session), so the body is only a pointer: the
 * order it names is checked with BinderPay over a signed request before
 * anything is marked paid. Always acknowledged, so the gateway stops retrying a
 * body that names no order of ours (a test, another project's).
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	const text = await request.text();
	let body: unknown = null;
	if (text.length <= MAX_BODY) {
		try {
			body = JSON.parse(text);
		} catch {
			body = null;
		}
	}
	await locals.services.get(PAYMENTS).notified(webhookReference(body));
	return json(WEBHOOK_ACK, { headers: { "cache-control": "no-store" } });
};
