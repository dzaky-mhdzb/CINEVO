# Introduction

CINEVO is a self-hosted streaming web app. You run one server, your viewers
create an account on it (a username is enough), and they get profiles, a
library, watch progress and a player that streams in the browser, casts to a TV,
or hands the link off to a native app.

It is a fork of [`nuvio-web`](https://github.com/zedensix/nuvio-web), an
unofficial web UI for the [Nuvio](https://nuvio.tv/) API. CINEVO keeps that API,
but serves it itself: accounts, profiles, addons, settings, library, progress
and history all live in the server's own SQLite database. No outside account is
needed.

It is a single container with one volume. That volume **is** the data: back it
up.

## What it is not

CINEVO **hosts no media**. Catalogs, metadata, streams and subtitles all come
from **addons**, using the Stremio addon protocol. The app is a shell around
whatever those addons return. It does not index, endorse or verify any addon or
its content, and it is not affiliated with or endorsed by Nuvio or Stremio.
Install only addons you have the right to use where you live.

## What you get

**Accounts and access.** Viewers sign up with a username or an email. A new
account starts with no access, so making accounts earns no free time (the admin
can set a trial instead); access runs on **vouchers**: codes the admin
generates, worth a number of days, that a viewer redeems from their account. An
account whose access ran out can still sign in, but sees a "your access has
ended" screen with a voucher box instead of anything to watch. See
[The admin page](admin).

**Addons the admin picks.** Default addons are pinned for every profile: always
on, listed first, impossible to remove. Viewers don't have to find or configure
an addon before the home screen has something on it. See [Addons](addons).

**Browse.** A home screen with a rotating hero, continue watching, your library
and one row per catalog the addons expose. A full catalog browser under
Discover, search that fans out across every addon serving a search catalog, and
detail pages with synopsis, cast, IMDb rating, trailer, a season and episode
carousel, and a "where to watch" row listing official streaming, rent and buy
options for your region.

**Watch.** A source picker that parses quality, codec, size and release details
out of each addon's stream label, with an auto-pick that honours your preferred
resolution. HLS via `hls.js` and direct playback through the video element's own
`src`, with audio-track switching on either. Addon subtitles converted from SRT
to WebVTT in the browser. Skip intro and outro via
[TheIntroDB](https://theintrodb.org). Auto-play next episode. Casting over the
standard Remote Playback API, with AirPlay hooks as the Safari fallback. Handoff
to an external player on mobile.

**Keep.** Library, continue watching and history per profile, your own
collections of titles, watch statistics, and a local-first sync store that makes
a bookmark or a progress save land instantly and reconcile in the background.
Open tabs stay in step with each other.

**Install it.** The app ships a web app manifest, so a browser will offer to
install it and it launches standalone, without browser chrome, from a home
screen or a dock.

**Make it yours.** Profiles with avatars, light/dark/system themes with a dim or
AMOLED dark style and seven accent colours, and settings for appearance and
playback.

**Run it.** An admin dashboard, on a port of its own if you want, with its own
sign-in: users and their access periods, vouchers, default addons, backends,
notifications and settings.

## License

[AGPL-3.0-or-later](https://github.com/dzaky-mhdzb/CINEVO/blob/main/LICENSE). If
you run a modified version as a network service, you must offer its source to
your users.

## Where to go next

- [Install](install) puts the container up.
- [Configuration](configuration) covers the environment variables and the
  reverse-proxy cases.
- [First run](first-run) walks from an empty server to a playing episode.
- [Architecture](architecture) is the contributor's entry point.
