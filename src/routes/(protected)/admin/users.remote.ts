import { error } from "@sveltejs/kit";
import * as v from "valibot";
import { BUILT_IN_BACKEND } from "#lib/backend/tokens.js";
import { toLoginEmail } from "#lib/core/brand.js";
import { m } from "#lib/i18n/index.js";
import { requireAdmin } from "#lib/server/guards.js";
import { command } from "$app/server";

// A bare username is <username>@cinevo.local, as on the sign-in form.
const login = v.pipe(
	v.string(),
	v.trim(),
	v.nonEmpty(() => m.admin_users_login_required()),
	v.maxLength(254),
	v.transform(toLoginEmail),
	v.email(() => m.admin_users_login_invalid()),
);
const password = v.pipe(
	v.string(),
	v.minLength(8, () => m.auth_password_hint()),
	v.maxLength(1024),
);
/** Unix ms; null for no end to the access period. */
const expiresAt = v.nullable(
	v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(8.64e15)),
);
const userId = v.pipe(v.string(), v.nonEmpty(), v.maxLength(64));

type Outcome = { ok: true } | { ok: false; message: string };

function backendUser(id: string) {
	const { event, email } = requireAdmin();
	const builtIn = event.locals.services.get(BUILT_IN_BACKEND);
	const user = builtIn.user(id);
	if (!user) {
		error(404, m.admin_users_not_found());
	}
	return { builtIn, user, self: user.email === email };
}

/** An admin account keeps its address and its access: those are NUVIO_ADMIN_EMAILS'. */
function refuseForAdmin(isAdmin: boolean): void {
	if (isAdmin) {
		error(400, m.admin_users_admin_locked());
	}
}

export const createManagedUser = command(
	v.object({ login, password, expiresAt }),
	async (input): Promise<Outcome> => {
		const { event } = requireAdmin();
		const created = await event.locals.services
			.get(BUILT_IN_BACKEND)
			.createAccount(input.login, input.password, input.expiresAt);
		return created
			? { ok: true }
			: { ok: false, message: m.admin_users_taken() };
	},
);

export const updateManagedUser = command(
	v.object({
		id: userId,
		login: v.optional(login),
		password: v.optional(password),
		expiresAt: v.optional(expiresAt),
	}),
	async (input): Promise<Outcome> => {
		const { builtIn, user } = backendUser(input.id);
		const renamed = input.login !== undefined && input.login !== user.email;
		if (renamed || input.expiresAt !== undefined) {
			refuseForAdmin(user.isAdmin);
		}
		const saved = await builtIn.updateUser(input.id, {
			email: renamed ? input.login : undefined,
			password: input.password,
			expiresAt: input.expiresAt,
		});
		return saved ? { ok: true } : { ok: false, message: m.admin_users_taken() };
	},
);

export const setUserSuspended = command(
	v.object({ id: userId, suspended: v.boolean() }),
	async ({ id, suspended }) => {
		const { builtIn, user } = backendUser(id);
		refuseForAdmin(user.isAdmin);
		await builtIn.updateUser(id, { suspended });
	},
);

export const deleteManagedUser = command(v.object({ id: userId }), ({ id }) => {
	const { builtIn, user, self } = backendUser(id);
	refuseForAdmin(user.isAdmin || self);
	builtIn.deleteUser(id);
});

/** Days onto every running access period at once; see `addDaysToActive`. */
export const addDaysToAll = command(
	v.object({
		days: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(3650)),
	}),
	({ days }): { count: number } => {
		const { event } = requireAdmin();
		return {
			count: event.locals.services.get(BUILT_IN_BACKEND).addDaysToActive(days),
		};
	},
);

export const setTrialDays = command(
	v.object({
		days: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(3650)),
	}),
	({ days }) => {
		const { event } = requireAdmin();
		event.locals.services.get(BUILT_IN_BACKEND).setTrialDays(days);
	},
);
