import { invalid, redirect } from "@sveltejs/kit";
import * as v from "valibot";
import { profileName } from "#lib/forms/schemas.js";
import { m } from "#lib/i18n/index.js";
import { MAIN_PROFILE, toProfileInput } from "#lib/nuvio/profile.js";
import { forgetProfiles } from "#lib/nuvio/profiles-data.js";
import { CACHE } from "#lib/services/index.js";
import { resolve } from "$app/paths";
import { form, getRequestEvent } from "$app/server";

const MAX_PROFILES = 6;

/**
 * A picture of the person's own choosing, by link: an https URL (the site is
 * served over https, so plain http would be blocked as mixed content), "" to
 * drop one, or absent to leave the profile's as it is. It only ever reaches an
 * `<img src>`.
 */
const avatarUrl = v.optional(
	v.pipe(
		v.string(),
		v.trim(),
		v.maxLength(2048, () => m.profiles_avatar_url_invalid()),
		v.check(
			(value) =>
				value === "" ||
				(URL.canParse(value) && new URL(value).protocol === "https:"),
			() => m.profiles_avatar_url_invalid(),
		),
	),
);

/** The account's one profile: its name, picture and colour. */
export const updateProfile = form(
	v.object({
		name: profileName,
		colorHex: v.fallback(
			v.pipe(v.string(), v.regex(/^#[0-9a-fA-F]{6}$/)),
			"#2563EB",
		),
		avatarId: v.optional(v.string()),
		avatarUrl,
	}),
	async ({ name, colorHex, avatarId, avatarUrl: url }, issue) => {
		const { locals } = getRequestEvent();
		const profileId = locals.profileId ?? MAIN_PROFILE;
		const existing = await locals.nuvio.profiles.list();
		const target = existing.find(
			(profile) => profile.profile_index === profileId,
		);
		if (!target) {
			invalid(issue.name(m.profiles_error_gone()));
		}
		if (target.pin_enabled) {
			invalid(issue.name(m.profiles_error_locked()));
		}

		await locals.nuvio.profiles.replace({
			p_client_max_profiles: MAX_PROFILES,
			p_profiles: existing.map((profile) => {
				if (profile.profile_index !== profileId) {
					return toProfileInput(profile);
				}
				return {
					...toProfileInput(profile),
					name,
					avatar_color_hex: colorHex,
					// A link wins over a catalog pick; an emptied link drops the picture it was.
					...(url === undefined
						? { avatar_id: avatarId || profile.avatar_id }
						: {
								avatar_id: url ? null : avatarId || profile.avatar_id,
								avatar_url: url || null,
							}),
				};
			}),
		});
		if (locals.session) {
			await forgetProfiles(
				locals.services.get(CACHE),
				locals.session.accountKey,
			);
		}
		redirect(303, resolve("settings/profile"));
	},
);
