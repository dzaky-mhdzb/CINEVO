import { json } from "@sveltejs/kit";
import * as v from "valibot";

/**
 * The Android app's JSON API (`/api/app/v1`, see `docs/app-api.md`). A failure
 * is a code, never text: the app words it in the phone's own language.
 */

const NO_STORE = { "cache-control": "no-store" };

export function reply(data: unknown): Response {
	return json(data, { headers: NO_STORE });
}

export function refuse(status: number, code: string): Response {
	return json({ error: code }, { status, headers: NO_STORE });
}

/** The request's JSON body checked against `schema`, or null when it doesn't fit. */
export async function bodyOf<T extends v.GenericSchema>(
	request: Request,
	schema: T,
): Promise<v.InferOutput<T> | null> {
	const raw: unknown = await request.json().catch(() => null);
	const parsed = v.safeParse(schema, raw);
	return parsed.success ? parsed.output : null;
}
