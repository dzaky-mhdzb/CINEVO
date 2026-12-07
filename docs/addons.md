# Addons

An addon is an HTTP service that publishes a manifest and answers requests for
catalogs, metadata, streams and subtitles. CINEVO speaks the Stremio addon
protocol, which is the same protocol Nuvio uses on mobile.

**The admin picks the addons.** On CINEVO a viewer doesn't install anything:
every profile gets the list on the admin page's **Addons** tab, in that order,
always on and impossible to remove. CINEVO neither ships nor recommends any
addon, and does not verify what one returns. Use only addons you have the right
to use in your jurisdiction.

## Installing one

On the admin page's **Addons** tab (see [The admin page](admin#addons)):

1. Paste the addon's URL. Either the manifest URL or the base URL works — the
   app normalizes it.
2. The server fetches the manifest, with the same guard and size cap as every
   other addon request, and adds it for every profile.

Until a list is saved there, `NUVIO_PINNED_ADDONS` is the list: a way to start a
server with its addons already in place. See
[Configuration](configuration#accounts-and-addons). An addon URL often carries
its configuration, a debrid key included, so keep it in `.env`.

An addon that requires configuration can't be added as listed: configure it on
its own page first and add the URL that page gives you.

## Order matters

Addons are consulted in the order the admin arranges them, and that order
decides:

- which addon's catalogs lead the home feed,
- which addon answers first for a title's metadata,
- the default order of the source list in the player.

Reorder them with the arrows on the admin page's **Addons** tab.

The same addon can be installed twice with different configurations. Each
install keeps its own catalogs: the second one's are told apart by a `~2` suffix
on the addon id in links and home layouts.

## When an addon is unreachable

A failed addon degrades to an empty row rather than failing the page. The admin
page's **Addons** tab marks it unreachable, and the app re-checks every five
seconds while anything is failing, so a transient outage recovers without a
manual reload.

A manifest that loads is cached for thirty minutes. The set of addons for a
profile is cached for a minute — or five seconds while any of them is failing.
An addon's answers are cached too, unless its `Cache-Control` says `no-store` or
`no-cache` (a `max-age` replaces the default, up to a day): catalogs for ten
minutes, titles' details and subtitles for an hour, addon directories for six.
Stream lists are always asked fresh.

## What the server does with an addon URL

Addon URLs are user-supplied, and the server fetches them, so every outbound
addon request goes through an SSRF guard: a scheme allowlist, a block on
loopback, link-local and other reserved ranges, and manual redirect following so
**every hop** is re-checked rather than only the first.

An addon on a private LAN address (`192.168.x.x`, `10.x.x.x`, a Tailscale
`100.x` address, an IPv6 unique-local one) loads like any other: it is your
network. An addon on `localhost` is refused, since inside the container that is
the server itself; point at the host's LAN address instead.

DNS rebinding between the check and the connection is still theoretically
possible; put an egress filter in front if that matters to you.

Addon responses are size-capped while they are read: 1 MB for a manifest, 5 MB
for a catalog, meta, stream or subtitle answer. A bigger one counts as an
invalid response, the same as malformed JSON.

## Fan-out

When a page needs several catalogs, the server requests them a few at a time
rather than all at once — a profile with a dozen providers would otherwise open
a dozen simultaneous upstream connections every time you load the home page.
Each request is time-bounded, and a provider that does not answer is simply left
out of the result. See [The addon pipeline](addon-pipeline).
