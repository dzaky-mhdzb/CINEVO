import type { BackendUser } from "./accounts.ts";
import { isoTime } from "./store.ts";

/** A user as GoTrue answers with one. */
export function userView(user: BackendUser) {
	const created = isoTime(user.created_at);
	const confirmed =
		user.email_confirmed_at === null ? null : isoTime(user.email_confirmed_at);
	return {
		id: user.id,
		aud: "authenticated",
		role: "authenticated",
		email: user.email,
		email_confirmed_at: confirmed,
		phone: "",
		confirmed_at: confirmed,
		last_sign_in_at:
			user.last_sign_in_at === null ? null : isoTime(user.last_sign_in_at),
		app_metadata: { provider: "email", providers: ["email"] },
		user_metadata: {},
		identities: [],
		created_at: created,
		updated_at: isoTime(user.updated_at),
		is_anonymous: false,
	};
}
