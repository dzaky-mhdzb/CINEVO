import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = ({ locals }) => {
	const builtIn = locals.services.get(BUILT_IN_BACKEND);
	const builtInAccount = builtIn.ownsSession(locals);
	return {
		builtInAccount,
		// An account made with "Continue with Google" has none until it sets one.
		hasPassword:
			!(builtInAccount && locals.session) ||
			builtIn.hasPassword(locals.session.user.id),
	};
};
