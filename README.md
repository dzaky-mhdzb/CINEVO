# CINEVO

A self-hosted streaming web app: your own server, your own accounts, and a
player that streams right in the browser tab.

CINEVO runs its own account backend, so viewers sign up on your server : no
third-party account needed. You decide who gets in and for how long: new
accounts start with no access, and access is granted and extended with voucher
codes you generate from the admin dashboard.

[![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)

<!-- Regenerate with `bun run graphics`; do not edit by hand. -->
<!-- markdownlint-disable MD033 -->

<img alt="CINEVO: watch anytime, anywhere" src="docs/images/feature-web.webp">

<!-- markdownlint-enable MD033 -->

## Disclaimer

CINEVO hosts no media. All catalogs, metadata, streams and subtitles come from
**addons** (the Stremio addon protocol) which **the server's admin installs and
is responsible for**. The app is a shell around whatever those addons return; it
does not endorse, index, or verify any addon or its content. Use only addons you
have the right to use in your jurisdiction.

## Features

### Accounts and access

- **Built-in accounts** : viewers sign up and sign in on your server, with a
  username or an email. No outside account service.
- **No free trial by default**: a new account waits for a voucher, so nobody
  farms free time with new accounts. The admin can set a trial instead.
- **Add days to everyone** with an active access period, in one action.
- **Access periods** : each account has days left, an end date, or no end at
  all. The days left are shown in the account and settings pages.
- **Vouchers** : the admin generates codes (`XXXX-XXXX-XXXX`) worth a number of
  days; a viewer redeems one from their account to extend access.
- **Expired, not locked out** : when access runs out the viewer can still sign
  in, but everything to watch is replaced with a "your access has ended" screen
  and a box to enter a voucher.

### Admin dashboard

- On **a port of its own** (`NUVIO_ADMIN_PORT`), with **its own sign-in and
  session**, separate from the site's: signing in as admin never touches the
  account you watch with.
- **Users** : add, edit, suspend, delete, and set each account's access period.
- **Vouchers** : generate in batches, copy, filter used / unused, delete unused.
- **Addons** : the default addons every profile gets, in order.
- **Dashboard** : who is active, sign-ins, new accounts, plays and the most
  watched titles.
- **Settings** : invite-only lock with an allowlist, and SMTP for password reset
  and email confirmation mails.

### Browse

- **Home** : a rotating hero spotlight, continue watching, your library, and a
  row per catalog the addons expose.
- **Discover** : every catalog from every addon, filtered by genre, paginated.
- **Search** : fans out across every addon that serves a search catalog, and
  remembers your recent queries.
- **Detail pages** : synopsis, cast, IMDb rating, trailer, season and episode
  carousel, and a _where to watch_ row listing the official streaming, rent and
  buy options for your region.

### Watch

- **Source picker** with quality, codec, size and release details parsed out of
  each stream's label, and an auto-pick that honours your preferred resolution.
- **HLS and direct playback**, with audio-track switching on either.
- **Subtitles** from addons, converted in the browser, with size, colour,
  background and an auto-selected preferred language.
- **Skip intro / outro** via [TheIntroDB](https://theintrodb.org).
- **Auto-play next episode**, with an end-of-episode panel.
- **Cast to a TV** (Chromecast on Chrome/Edge, AirPlay in Safari).
- **Play in an external player** : Android's chooser, VLC on iOS, or copy the
  link on desktop.
- **Playback diagnostics** : a stream the browser can't decode (HEVC/AV1 video,
  Dolby/DTS audio) raises a clear banner instead of a black screen.
- **Keyboard shortcuts** : see below.

### Library and profiles

- **Profiles**, with avatars and an optional PIN.
- Library, continue watching and history, kept per profile on the server and
  kept in step across open tabs.
- **Collections** : your own folders of titles, separate from the library.
- **Watch stats** and a full, editable history under Account.
- **Themes** : light / dark / system, a dim or AMOLED dark style, and accent
  colours.
- **Accessible by default** : every route is checked against WCAG 2 A/AA (axe).

## Getting started

### Run from source

You need [Bun](https://bun.sh).

```bash
bun install
cp .env.example .env    # then edit it, see Configuration
bun run build
bun run start           # the site on :3000, the admin dashboard on NUVIO_ADMIN_PORT
```

### Docker

Build the image from this repository:

```bash
docker build -t cinevo .
docker run -p 3000:3000 -p 3001:3001 \
  -v ./data:/app/data \
  -e NUVIO_DEFAULT_BACKEND=builtin \
  -e NUVIO_SEED_ACCOUNT=admin:change-me \
  -e NUVIO_ADMIN_EMAILS=admin@cinevo.local \
  -e NUVIO_ADMIN_PORT=3001 \
  cinevo
```

Open `http://localhost:3001/admin`, sign in as `admin` with the password from
`NUVIO_SEED_ACCOUNT` (change it afterwards), add the default addons, and
generate vouchers. Viewers use `http://localhost:3000`.

`compose.yaml` builds the same image, with an optional Redis cache.

### Configuration

Everything is set through environment variables (`.env` when running from
source). The ones CINEVO adds or relies on:

| Variable                                                | What it does                                                                     |
| ------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `NUVIO_DEFAULT_BACKEND`                                 | `builtin`: use this server's own account backend.                                |
| `NUVIO_SEED_ACCOUNT`                                    | `<username or email>:<password>`, created at boot if missing.                    |
| `NUVIO_ADMIN_EMAILS`                                    | Admin accounts, comma separated. A username `admin` is `admin@cinevo.local`.     |
| `NUVIO_ADMIN_PORT`                                      | Serves the admin dashboard on its own port. Unset: `/admin` on the site's port.  |
| `NUVIO_PINNED_ADDONS`                                   | Addons every profile gets, always on. Keep URLs carrying a debrid key in `.env`. |
| `NUVIO_PUBLIC_URL`                                      | The site's public address, for links in emails.                                  |
| `NUVIO_GOOGLE_CLIENT_ID` / `NUVIO_GOOGLE_CLIENT_SECRET` | "Continue with Google" on sign-in and sign-up (see below).                       |
| `NUVIO_DATA_DIR`                                        | Where the SQLite database lives. Default `data`; put it on a volume.             |
| `PORT`                                                  | The site's port. Default `3000`.                                                 |

**Google sign-in.** In the Google Cloud Console, create an OAuth client of type
"Web application" with `<NUVIO_PUBLIC_URL>/auth/google/callback` as its
authorized redirect URI, then set both variables. A Google account signs in to
the account with the same address (linking it), or gets a new one with the same
trial as a sign-up. From then on that account signs in with Google only: its
password, password reset and password change are turned off, and it confirms
deleting itself with its email. Admin addresses can't use Google, and the
invite-only lock still applies.

Viewers who sign in with a password change it under Account → Overview.

The data directory holds every account, session, profile, library and voucher.
Back it up, and run one server per data directory.

Behind a reverse proxy that terminates HTTPS, set `PROTOCOL_HEADER` (for example
`x-forwarded-proto`) and `HOST_HEADER` (`x-forwarded-host`). Running it on the
public internet is on you: put it behind HTTPS, and keep the admin port off the
open internet (a VPN, or a proxy rule that only lets you in).

`.env.example` lists every variable with a comment.

## Keyboard shortcuts

In the player:

| Key                     | Action                  |
| ----------------------- | ----------------------- |
| `Space` / `K`           | Play / pause            |
| `←` / `J` and `→` / `L` | Seek 10s back / forward |
| `↑` / `↓`               | Volume                  |
| `M`                     | Mute                    |
| `F`                     | Fullscreen              |
| `C`                     | Cycle subtitle track    |
| `I`                     | Info overlay            |
| `N`                     | Next episode            |
| `E`                     | Episode list            |
| `Esc`                   | Close the open panel    |

## Development

```bash
bun run dev          # dev server on :5173
bun run type-check   # svelte-check + tsc
bun run lint         # biome + tailwind class lint
bun run test:unit    # vitest
bun run graphics     # re-render the image at the top of this README
```

Built with SvelteKit and Svelte 5, Tailwind 4 and shadcn-svelte, compiled by
`@sveltejs/adapter-bun` into a single server binary with SQLite (`bun:sqlite`)
for storage. The technical notes in [`docs/`](docs/) are inherited from upstream
and still use its name.

## Credits

CINEVO is a fork of [nuvio-web](https://github.com/zedensix/nuvio-web) by
Zedensix and contributors. Not affiliated with or endorsed by Nuvio or the
nuvio-web authors.

## License

[AGPL-3.0-or-later](LICENSE). If you run a modified version as a network
service, you must offer its source to your users.
