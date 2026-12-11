/**
 * The instance's own brand: what the app calls itself everywhere a person
 * reads it. Code that talks to the backend still says "nuvio" (the protocol
 * it speaks); nothing user-visible does.
 */

/** Shown in the browser tab, the footer and the install prompt. */
export const APP_NAME = "CINEVO";

/**
 * The headline search results and link previews show: the sign-in page is the
 * one page a crawler reaches, so it carries this instead of "Sign in".
 */
export const APP_HEADLINE = `${APP_NAME} · Nonton Film & Serial Terbaru Kapan Saja`;

/** What search engines and link previews show under the headline. */
export const APP_DESCRIPTION =
	"Nonton film dan serial terbaru di CINEVO. Lanjutkan tontonan dari HP atau laptop, simpan watchlist, dan pantau jadwal episode baru di satu tempat.";

/** The line under the auth screens' tagline: the visible text a snippet can quote. */
export const APP_PITCH =
	"Film dan serial terbaru, siap ditonton kapan saja. Lanjutkan dari perangkat mana pun.";

/** Lowercase identifier for user agents and similar machine-read places. */
export const APP_SLUG = "cinevo";

/**
 * Where this build's source lives. The AGPL requires offering it to everyone
 * who uses the app over a network, so point it at your fork.
 */
export const SOURCE_URL = "https://github.com/dzaky-mhdzb/CINEVO";

/** The community server, linked from Settings → About. Null: no link. */
export const DISCORD_URL: string | null = "https://discord.gg/gmJuTHVfTP";

/**
 * Where this build's desktop app installers are downloaded from (a GitHub
 * `releases/latest/download` URL). Null: no desktop app is published, and the
 * install dialog offers the installable web app alone.
 */
export const DESKTOP_RELEASES_URL: string | null = null;

/**
 * Accounts are keyed by email, but a sign-in may give a bare username
 * (`admin`): it stands for `<username>@<LOCAL_EMAIL_DOMAIN>`. `.local` is
 * reserved for local networks, so no real mailbox can collide with it.
 */
export const LOCAL_EMAIL_DOMAIN = `${APP_SLUG}.local`;

const USERNAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

/** A username becomes its local email; anything else (an email, junk) is returned trimmed, for the email check to judge. */
export function toLoginEmail(identifier: string): string {
	const trimmed = identifier.trim();
	return USERNAME.test(trimmed)
		? `${trimmed.toLowerCase()}@${LOCAL_EMAIL_DOMAIN}`
		: trimmed;
}
