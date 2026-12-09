<!-- markdownlint-disable MD033 MD041 -->

<div align="center">

<img src="static/logo.webp" alt="CINEVO" width="96">

# CINEVO

**Watch anytime, anywhere.**

A self-hosted streaming web app: your own server, your own accounts, and a
player that streams right in the browser tab.

[![License](https://img.shields.io/badge/license-AGPL--3.0--or--later-blue)](LICENSE)
[![SvelteKit](https://img.shields.io/badge/SvelteKit-Svelte%205-ff3e00?logo=svelte&logoColor=white)](https://svelte.dev)
[![Bun](https://img.shields.io/badge/runtime-Bun-f9f1e1?logo=bun&logoColor=black)](https://bun.sh)

[**Live site**](https://cinevo.my.id) · [Docs](docs/introduction.md) ·
[Self-host](#quick-start) · [Deploy on a VPS](docs/deploy-vps.md)

</div>

<!-- Regenerate with `bun run graphics`; do not edit by hand. -->
<img alt="CINEVO: watch anytime, anywhere" src="docs/images/feature-web.webp">

## What is CINEVO?

CINEVO is a streaming front end you run on your own server. Viewers sign up on
your instance (no third-party account), browse catalogs from Stremio-protocol
addons, and watch in the browser, on a phone, or installed as an app. You decide
who gets in and for how long, from an admin dashboard that lives on a port of
its own.

## Highlights

- **Plays in the tab**: HLS and direct streams, subtitles, audio tracks, skip
  intro, auto-next, and casting to a TV.
- **Your own accounts**: sign up with a username, an email or Google; access is
  granted with voucher codes or a trial you set.
- **Admin dashboard** on its own port and its own sign-in: users, vouchers,
  addons, activity and maintenance mode.
- **Watch party**: friends watch in sync from a link, no account needed.
- **Offline**: install it as an app and download titles for the plane.
- **Profiles and themes**: per-profile library and progress, PINs, light and
  dark, accent colours.

## Screenshots

<table>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.webp">
        <img alt="Home" src="docs/images/home.webp">
      </picture>
      <p align="center"><b>Home</b></p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/detail-dark.webp">
        <img alt="Title detail" src="docs/images/detail.webp">
      </picture>
      <p align="center"><b>Title detail</b></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/player-dark.webp">
        <img alt="Player" src="docs/images/player.webp">
      </picture>
      <p align="center"><b>Player</b></p>
    </td>
    <td width="50%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/images/sources-panel-dark.webp">
        <img alt="Source picker" src="docs/images/sources-panel.webp">
      </picture>
      <p align="center"><b>Source picker</b></p>
    </td>
  </tr>
</table>

More in [docs/showcase.md](docs/showcase.md).

## Disclaimer

CINEVO hosts no media. All catalogs, metadata, streams and subtitles come from
**addons** (the Stremio addon protocol), which **the server's admin installs and
is responsible for**. The app is a shell around whatever those addons return; it
does not endorse, index, or verify any addon or its content. Use only addons you
have the right to use in your jurisdiction.

## Features

<details>
<summary><b>Accounts and access</b></summary>

- **Built-in accounts**: viewers sign up and sign in on your server with a
  username or an email. No outside account service.
- **Continue with Google**, optional: a Google account links to the account with
  the same address, or creates one.
- **Access periods**: each account has days left, an end date, or no end at all,
  shown on the account and settings pages.
- **Vouchers** (`XXXX-XXXX-XXXX`) add days to an account. A code can serve
  several people and can expire on a date.
- **No free trial by default**, so nobody farms free time with new accounts. The
  admin can set one.
- **Expired, not locked out**: an account whose access ran out can still sign
  in, and sees a box to enter a voucher instead of the catalog.

</details>

<details>
<summary><b>Admin dashboard</b></summary>

- On **a port of its own** (`NUVIO_ADMIN_PORT`), with **its own sign-in and
  session**: signing in as admin never touches the account you watch with.
- **Dashboard**: who is active, sign-ins, new accounts, plays and the most
  watched titles.
- **Users**: add, edit, suspend, delete, set access periods, or add days to
  everyone at once.
- **Vouchers**: generate in batches with a use count and an expiry date, copy,
  filter, delete unused ones.
- **Addons**: the default addons every profile gets, in order.
- **Settings**: an invite-only lock with an allowlist, SMTP for password reset
  and confirmation mails, and a **maintenance switch** that holds everyone but
  admins on a maintenance page.

</details>

<details>
<summary><b>Browse</b></summary>

- **Home**: a rotating hero, continue watching, your library, and a row per
  addon catalog.
- **Discover**: every catalog from every addon, filtered by type and genre.
- **Search** across every addon that serves a search catalog, with recent
  queries.
- **Detail pages**: synopsis, cast, IMDb rating, trailer, seasons and episodes,
  and where to watch it officially in your region.
- **Calendar**: upcoming and recent episodes of the series in your library.

</details>

<details>
<summary><b>Watch</b></summary>

- **Source picker** with quality, codec, size and release details parsed from
  each stream, and an auto-pick that honours your preferred resolution.
- **HLS and direct playback**, with audio-track switching on either.
- **Subtitles** from addons, with size, colour, background and a preferred
  language.
- **Skip intro and outro** via [TheIntroDB](https://theintrodb.org), and
  **auto-play next episode**.
- **Cast to a TV** (Chromecast on Chrome and Edge, AirPlay in Safari), or open
  the stream in an external player.
- **Playback diagnostics**: a stream the browser can't decode raises a clear
  banner instead of a black screen.

</details>

<details>
<summary><b>Watch party</b></summary>

Start a party from the player and send the link. Guests type a name and join,
with no account, addon or debrid service, and follow your play, pause and seek
in sync. You can let guests control playback too. See
[docs/watch-party.md](docs/watch-party.md).

</details>

<details>
<summary><b>Library, profiles and offline</b></summary>

- **Profiles** with an optional PIN, and an avatar from a set of built-in faces
  or any image by link.
- Library, continue watching and history per profile, kept on the server and in
  step across open tabs.
- **Collections**: your own folders of titles.
- **Watch stats** and an editable history.
- **Install as an app** (Chromium, Safari) and **download titles** to watch
  offline. See [docs/downloads.md](docs/downloads.md).
- **Themes**: light, dark or system, a dim or AMOLED dark style, and accent
  colours.
- **Accessible**: every route is checked against WCAG 2 A/AA with axe.

</details>

## Quick start

### Docker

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

1. Open `http://localhost:3001/admin` and sign in as `admin` with the password
   from `NUVIO_SEED_ACCOUNT`. Change it afterwards.
2. Add the default addons and generate vouchers.
3. Viewers use `http://localhost:3000`.

`compose.yaml` builds the same image, with an optional Redis cache. To put it on
the internet, follow [Deploy on a VPS](docs/deploy-vps.md) (Docker and a
Cloudflare Tunnel).

### From source

You need [Bun](https://bun.sh).

```bash
bun install
cp .env.example .env    # then edit it, see Configuration
bun run build
bun run start           # the site on :3000, the admin dashboard on NUVIO_ADMIN_PORT
```

## Configuration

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

`.env.example` lists every variable with a comment, and
[docs/configuration.md](docs/configuration.md) explains them.

<details>
<summary><b>Google sign-in</b></summary>

In the Google Cloud Console, create an OAuth client of type "Web application"
with `<NUVIO_PUBLIC_URL>/auth/google/callback` as its authorized redirect URI,
then set both variables. A Google account signs in to the account with the same
address (linking it), or gets a new one with the same trial as a sign-up. From
then on that account signs in with Google only. Admin addresses can't use
Google, and the invite-only lock still applies.

</details>

**Keep in mind:**

- The data directory holds every account, session, profile, library and voucher.
  Back it up, and run one server per data directory.
- Behind a reverse proxy that terminates HTTPS, set `PROTOCOL_HEADER`
  (`x-forwarded-proto`) and `HOST_HEADER` (`x-forwarded-host`).
- Keep the admin port off the open internet: a VPN, Cloudflare Access, or a
  proxy rule that only lets you in.

## Documentation

| Guide                                                  | What it covers                             |
| ------------------------------------------------------ | ------------------------------------------ |
| [Introduction](docs/introduction.md)                   | What CINEVO is, and what it is not         |
| [Install](docs/install.md)                             | Docker, Compose, upgrading, without Docker |
| [Deploy on a VPS](docs/deploy-vps.md)                  | Tunnel, Cloudflare Access, backups         |
| [First run](docs/first-run.md)                         | From an empty server to the first viewer   |
| [Admin dashboard](docs/admin.md)                       | Every tab, users and vouchers              |
| [Addons](docs/addons.md)                               | Default and pinned addons                  |
| [Player](docs/player.md)                               | Sources, subtitles, casting, diagnostics   |
| [Watch party](docs/watch-party.md)                     | Hosting and joining                        |
| [Downloads and offline](docs/downloads.md)             | Installing the app, offline viewing        |
| [Profiles and settings](docs/profiles-and-settings.md) | Profiles, PINs, themes                     |
| [Security](docs/security.md)                           | Sessions, the admin port, what to expose   |
| [Troubleshooting](docs/troubleshooting.md)             | Common problems and fixes                  |

<details>
<summary><b>Keyboard shortcuts</b></summary>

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

</details>

## Development

```bash
bun run dev          # dev server on :5173
bun run type-check   # svelte-check + tsc
bun run lint         # every linter and formatter, fixing in place
bun run test:unit    # vitest
bun run test:e2e     # Playwright, against the production image
bun run graphics     # re-render the image at the top of this README
```

Built with SvelteKit and Svelte 5, Tailwind 4 and shadcn-svelte, compiled by
`@sveltejs/adapter-bun` into a single server binary with SQLite (`bun:sqlite`)
for storage. See [docs/development.md](docs/development.md) and
[CONTRIBUTING.md](CONTRIBUTING.md). The technical notes in `docs/` are inherited
from upstream and some still use its name.

## Credits

CINEVO is a fork of [nuvio-web](https://github.com/zedensix/nuvio-web) by
Zedensix and contributors. Not affiliated with or endorsed by Nuvio or the
nuvio-web authors. The built-in profile avatars are DiceBear's
[Moods](https://www.dicebear.com/styles/moods/) style (CC0 1.0).

## License

[AGPL-3.0-or-later](LICENSE). If you run a modified version as a network
service, you must offer its source to your users.
