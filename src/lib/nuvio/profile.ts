import { imageUrlOrNull } from "#lib/core/url.js";
import type { AvatarCatalogEntry, Profile, ProfileInput } from "./types.ts";

/** Slot 1: the account's one profile, and the one whose addons others could share. */
export const MAIN_PROFILE = 1;

export interface ProfileView extends Profile {
	/** Resolved avatar image, or null when the profile falls back to a colour tile. */
	avatarImageUrl: string | null;
}

export function toProfileView(
	profile: Profile,
	catalog: Map<string, AvatarCatalogEntry>,
	resolveUrl: (storagePath: string) => string,
): ProfileView {
	const entry = profile.avatar_id ? catalog.get(profile.avatar_id) : undefined;
	// A custom backend picks these, so only an http(s) URL reaches an `src`.
	return {
		...profile,
		avatarImageUrl: imageUrlOrNull(
			profile.avatar_url || (entry ? resolveUrl(entry.storage_path) : null),
		),
	};
}

const COLOR_PATTERN = /^#[0-9a-f]{3,8}$/i;

/** A catalog colour, only when it is a plain hex colour: it goes into a `style`. */
export function safeColor(value: string | null | undefined): string | null {
	return value && COLOR_PATTERN.test(value) ? value : null;
}

export function profileInitial(name: string): string {
	return name.trim().charAt(0).toUpperCase() || "?";
}

/** A profile as it goes back in a full replace: what it is, nothing derived. */
export function toProfileInput(profile: Profile): ProfileInput {
	return {
		profile_index: profile.profile_index,
		name: profile.name,
		avatar_color_hex: profile.avatar_color_hex,
		uses_primary_addons: profile.uses_primary_addons,
		avatar_id: profile.avatar_id,
		avatar_url: profile.avatar_url,
	};
}
