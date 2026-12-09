import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals }) => {
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	const builtInAccount = builtIn.ownsSession(locals);
	return {
		builtInAccount,
		// "google": signs in with Google only, so no password to change.
		signInMethod:
			builtInAccount && locals.session
				? builtIn.signInMethod(locals.session.user.id)
				: null,
	};
};
