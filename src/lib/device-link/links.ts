import { randomBytes, randomInt } from "node:crypto";
import { isTvAgent } from "#lib/tv/detect.js";

/** What kind of device asked to be signed in, for the phone to show. */
export type DeviceKind = "tv" | "computer" | "other";

/** A sign-in a phone may approve: the code on the device's screen. */
export interface PendingLink {
	code: string;
	device: DeviceKind;
	/** Epoch ms. */
	expiresAt: number;
}

/** What the device learns when it asks how its link is doing. */
export type LinkState<Grant> =
	| { state: "pending" }
	| { state: "expired" }
	| { state: "approved"; grant: Grant };

interface Entry<Grant> extends PendingLink {
	secret: string;
	grant: Grant | null;
}

/** A code lives this long: long enough to find a phone, short enough to guess at. */
export const LINK_TTL_MS = 10 * 60 * 1000;
/** Pending links kept at once; a flood beyond it is turned away, not stored. */
const MAX_PENDING = 5000;
// No 0/O, 1/I/L: the code is read off a TV across a room and typed on a phone.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;

/** `abcd efgh`, `ABCD-EFGH` → `ABCDEFGH`; anything not in the alphabet drops. */
export function normalizeCode(input: string): string {
	return input
		.toUpperCase()
		.split("")
		.filter((char) => ALPHABET.includes(char))
		.join("")
		.slice(0, CODE_LENGTH);
}

/** `ABCDEFGH` → `ABCD-EFGH`, the way the screen shows it. */
export function formatCode(code: string): string {
	return `${code.slice(0, CODE_LENGTH / 2)}-${code.slice(CODE_LENGTH / 2)}`;
}

/** A TV or a computer from its user agent, for the phone's "Sign in on …?". */
export function deviceKindOf(userAgent: string): DeviceKind {
	if (isTvAgent(userAgent)) {
		return "tv";
	}
	if (/windows nt|macintosh|x11|\bcr[o]s\b|linux x86_64/i.test(userAgent)) {
		return "computer";
	}
	return "other";
}

/**
 * Sign-in by QR code: a device without a keyboard (a TV) or with nobody's
 * password on it shows a code, a phone already signed in approves it, and the
 * device's next poll is signed in to the same account with a session of its
 * own. The device holds a secret (in a cookie) that only it can claim with;
 * the code it shows only names the link to approve.
 *
 * In memory, process-wide: a restart drops the pending links, which costs a
 * fresh code on the TV and nothing else.
 */
export class DeviceLinks<Grant> {
	readonly #bySecret = new Map<string, Entry<Grant>>();
	readonly #byCode = new Map<string, Entry<Grant>>();

	constructor(private readonly now: () => number = Date.now) {}

	/** A new link for a device, or null when too many are pending already. */
	start(device: DeviceKind): (PendingLink & { secret: string }) | null {
		this.#prune();
		if (this.#bySecret.size >= MAX_PENDING) {
			return null;
		}
		let code = this.#newCode();
		while (this.#byCode.has(code)) {
			code = this.#newCode();
		}
		const entry: Entry<Grant> = {
			code,
			device,
			expiresAt: this.now() + LINK_TTL_MS,
			secret: randomBytes(32).toString("base64url"),
			grant: null,
		};
		this.#bySecret.set(entry.secret, entry);
		this.#byCode.set(code, entry);
		return { code, device, expiresAt: entry.expiresAt, secret: entry.secret };
	}

	/** The link a code names, while it waits for approval; null otherwise. */
	find(code: string): PendingLink | null {
		const entry = this.#live(this.#byCode.get(normalizeCode(code)));
		if (!entry || entry.grant !== null) {
			return null;
		}
		return {
			code: entry.code,
			device: entry.device,
			expiresAt: entry.expiresAt,
		};
	}

	/** Approves a waiting link for `grant`. False when it is unknown, used or expired. */
	approve(code: string, grant: Grant): boolean {
		const entry = this.#live(this.#byCode.get(normalizeCode(code)));
		if (!entry || entry.grant !== null) {
			return false;
		}
		entry.grant = grant;
		return true;
	}

	/** Turns a link down: the device's next poll finds it gone. */
	deny(code: string): void {
		const entry = this.#byCode.get(normalizeCode(code));
		if (entry && entry.grant === null) {
			this.#remove(entry);
		}
	}

	/** The device's poll. An approval is handed out once, then the link is gone. */
	claim(secret: string): LinkState<Grant> {
		const entry = this.#live(this.#bySecret.get(secret));
		if (!entry) {
			return { state: "expired" };
		}
		if (entry.grant === null) {
			return { state: "pending" };
		}
		this.#remove(entry);
		return { state: "approved", grant: entry.grant };
	}

	#live(entry: Entry<Grant> | undefined): Entry<Grant> | null {
		if (!entry) {
			return null;
		}
		if (entry.expiresAt <= this.now()) {
			this.#remove(entry);
			return null;
		}
		return entry;
	}

	#remove(entry: Entry<Grant>): void {
		this.#bySecret.delete(entry.secret);
		this.#byCode.delete(entry.code);
	}

	#prune(): void {
		const now = this.now();
		for (const entry of this.#bySecret.values()) {
			if (entry.expiresAt <= now) {
				this.#remove(entry);
			}
		}
	}

	#newCode(): string {
		let code = "";
		for (let i = 0; i < CODE_LENGTH; i++) {
			code += ALPHABET[randomInt(ALPHABET.length)];
		}
		return code;
	}
}
