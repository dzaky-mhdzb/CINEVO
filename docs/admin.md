# The admin page

`/admin` is a self-hosting surface, not a user feature. It shows how **this
instance** is used, decides who may sign in and through which backend, and tells
the admins when something needs a look.

It is the only part of the app with server-owned state.

## Who gets in

`NUVIO_ADMIN_EMAILS` — comma or whitespace separated — declares the server
admins. Unset means there is no admin surface at all.

It is deliberately an environment variable and not a database row: who can
administer the server is a **deployment decision**, not something a signed-in
user can write.

Non-admins get a **404, not a 403**, so the page does not announce itself to a
signed-in user who has no business knowing it is there. Every route _and_ every
remote function re-checks; the nav entry is cosmetic.

Server admins can always sign in, allowlisted or not, so a typo in the allowlist
can never lock you out of the page that fixes it.

### On a port of its own

With `NUVIO_ADMIN_PORT` set (say `3001`), the dashboard moves there: `/admin`
404s on the site's port, and the admin port serves nothing but the dashboard,
its sign-in page and the build's assets. Publish that port only where admins can
reach it.

The admin port has its own sign-in page, `/admin/login`, and its own session
cookies (`cinevo_admin_session`, `cinevo_admin_profile`): cookies don't tell
ports apart, so the names must. Signing in or out there leaves the site's
session alone, and the other way round. The form signs in through the instance's
default backend; an account that isn't a server admin is signed out again at
once and told so. A session whose email stops being an admin is signed out on
its next request and sent back to the sign-in page.

## Tabs

The page has eight tabs: **Dashboard** (maintenance mode and the numbers),
**Users**, **Vouchers**, **Payments**, **Addons**, **Backends**,
**Notifications** and **Settings** (the lock, the allowlist and SMTP). The tab
is in the URL as `?tab=users`, `?tab=settings` and so on, so a link (a
notification email, a bookmark) opens the right one; the dashboard is bare
`/admin`, and an unknown value falls back to it. Switching tabs does not reload
the page's data. On a phone the tab row scrolls sideways.

## Users

The **Users** tab lists the accounts on the built-in backend, searchable by
username or email, with each one's status (active, suspended or expired), its
access period and its last sign-in.

**Add user** creates an account with a username (or an email) and a password; a
bare username stands for `<username>@cinevo.local`, and they sign in with the
username alone. **Edit** renames an account, sets a new password (which signs it
out everywhere) and sets its **access period**: no limit, a number of days from
now, or until a date. **Suspend** refuses sign-in and ends the account's
sessions; **Delete** removes the account and everything it saved.

An admin account always has access: it can't be suspended, renamed, deleted or
given an access period.

**Trial for new sign-ups** is the access an account made on the sign-up page
starts with: none (`0`) unless you change it. With no trial, making accounts
earns nobody free time: a new account signs in, sees "Activate your account"
with a voucher box, and watches once it redeems one. To let someone try first,
generate a short voucher (a day, say) and hand it to them. Accounts you add
yourself get the period you set.

**Add days to everyone** moves every running access period the same number of
days later, from each account's own end date: compensation for downtime, or a
gift. It leaves expired, suspended and unlimited accounts alone, and admins: an
expired account (one that never redeemed a voucher included) gets nothing it
didn't pay for. The confirmation says how many accounts it reaches.

### Access

Only a **suspended** account is refused at sign-in. An account whose access
period has run out still signs in, but its addons are emptied and the app shows
"Your access has ended" with a voucher box instead of anything to watch; its
Account and Settings pages still open. Each viewer's Account and Settings pages
show how many days they have left, and the packages they can buy once
[payments](#payments) are set up.

### Emailing members

**Email members**, at the bottom of the Users tab, sends one email to all
members, to those whose access is running, or to those whose access has ended.
It goes out through the server set up under [Email (SMTP)](#email-smtp), so set
that up first. Write a subject and a plain-text message (a blank line starts a
new paragraph); **Send me a test** sends it only to the address you give, or to
your own. Sending to members asks to confirm, then runs on the server in the
background, two emails at a time, and the card shows how far it got and how many
failed. Suspended accounts and accounts made with a bare username (no mailbox)
are skipped. One broadcast runs at a time; restarting the server stops the rest
of one in flight.

## Vouchers

A voucher is a code (`XXXX-XXXX-XXXX`) that adds days to an account's access
period, once. **Generate** makes a batch: how many, days each, and an optional
note (`December batch`); copy one code or the whole batch. The list shows each
code's value, whether it is unused or who used it, and when it was made; filter
it by status, and delete a code you no longer want to honour.

A viewer redeems a code from their account page, or from the "access has ended"
screen. The new end date is counted from the later of now and the current end
date, so a code redeemed early adds to the time left rather than replacing it.
An account with no time limit doesn't need one and is told so. Redeeming is
rate-limited to 10 tries per 15 minutes.

## Payments

Viewers can buy watch time themselves, paying by QRIS through
[BinderPay](https://binderpay.id): they pick a package and CINEVO shows a QRIS
code right in the checkout popup, with no trip to a payment page. They scan it
with any e-wallet or banking app (or save the image and open it from that app's
scanner when paying on the same phone), and the popup closes with the days added
as soon as the payment goes through. Packages are only on offer to accounts with
a time limit, never to admins, and only once BinderPay is set up.

**Packages and prices.** Each package is a number of days, a price in rupiah and
an optional discount price. With a discount, the viewer pays the discount price
and sees the normal price crossed out next to it, with the saving in percent.
The defaults are 1 day for Rp2.000, 7 days for Rp14.000 and 30 days for
Rp45.000. Prices start at Rp1.000 (BinderPay's minimum), and two packages can't
have the same number of days.

**Setting up BinderPay**, in the sandbox first:

1. In BinderPay's dashboard (`dashboard-sandbox.binderpay.id` for the sandbox),
   copy your partner ID into **Partner ID**.
2. Press **Generate key pair**. CINEVO keeps the private key, encrypted, and
   never shows it again; it shows the **public key** to copy.
3. In BinderPay's dashboard, register that public key, and set the project's
   **callback URL** to the one shown here
   (`https://<your site>/api/payments/binderpay`). QRIS callbacks go to the
   project's callback URL, not one sent with each payment.
4. Buy the 1-day package with a test account and check the order turns **Paid**
   under **Recent orders**.

Pasting your own RSA private key (PEM) instead of generating one works too.
**Production (real money)** switches to `api.binderpay.id`; BinderPay gives
production its own partner ID and keys, so set those up again when you switch.

**How a payment counts.** Each checkout is an order with its own ID and a
dynamic QRIS code valid for 30 minutes; opening the same package again while the
code is still valid shows that code again rather than making a second order.
BinderPay's webhook only says which order to look at: CINEVO then asks BinderPay
for that payment's status itself, with its signed key, and adds the days only
when BinderPay says it is paid and the amount matches. A forged webhook can't
add days. The popup also asks every few seconds while the code is up, and a
background check every two minutes catches a payment whose webhook was lost. An
unpaid code past its end is cancelled at BinderPay and the order closes as
expired. The amount on the code can be a little above the package price when
BinderPay adds its fee; the popup says so. Days count from the later of now and
the current end date, like a voucher. Checkouts are rate-limited to 10 per 15
minutes per account.

BinderPay only accepts a request stamped within about five minutes of its own
clock, and that clock can be off (the sandbox's ran six minutes slow, which
showed up as "Timestamp expired"). CINEVO then retries with the timestamp
shifted a few minutes either way and keeps the shift that worked, so a payment
still goes through.

## Maintenance mode

The **Maintenance mode** switch at the top of the dashboard closes the site to
everyone but admins: every page sends viewers, signed in or not, to a
maintenance page with your message (by default "Mohon maaf, kami sedang
maintenance. Silakan tunggu beberapa saat."). It takes effect at once; change
the message and press **Save message**. Turn it off and the site is open again.

While it is on, admins can still use the site and the dashboard, the sign-in
page stays open (so an admin can sign in to look around), and `/api/health` and
BinderPay's webhook keep answering: the container stays healthy, and a payment
made just before still counts.

## Addons

The **Addons** tab is the list every profile gets, in order: always on, listed
first, and impossible for a viewer to add, remove or change. Add one by its
manifest URL, reorder with the arrows, remove it for everyone. An addon that
doesn't answer is marked "not reachable right now". Until you save a list here,
`NUVIO_PINNED_ADDONS` is the list; after that, this one wins.

## Locking the instance

Locking blocks sign-in and sign-up for anyone not on the allowlist, and signs
out existing sessions on their next request — a session cookie would otherwise
outlive the decision by thirty days.

The check runs per request against the local database and is a single indexed
lookup.

This is how you run an instance for a handful of people without leaving sign-up
open to the internet.

A locked instance also refuses every custom backend outright, at sign-in and on
the next request of any session already on one: the allowlist is a list of
emails, and only the instance's default backend is trusted to say which email
someone has.

## Backends

The **Backends** tab decides which Supabase-style backend accounts come from.

**Default backend.** Empty means the official Nuvio API. Set a URL and its
publishable (anon) key to replace it for everyone who doesn't pick a backend of
their own: this is for an instance whose users all live on a self-hosted
backend. Leave the key empty for a
[Nuvio self-hosted](https://github.com/NuvioMedia/self-host) server: it is read
from the server's `/.well-known/nuvio` (only the key: its `backend_url` says
`localhost` in local mode, so the URL you typed is kept). **Test connection**
asks its `/auth/v1/settings` with that key before you save. The default is the
one backend whose emails count for `NUVIO_ADMIN_EMAILS` and the allowlist, so
sign in through it to keep reaching this page. Because an admin typed it, it may
sit on your LAN (`http://192.168.…` is fine), but it is still HTTP or HTTPS
only, without credentials in the URL, and every request to it has the same
timeout and response cap as any other backend.

Changing the default signs out everyone on the previous one, the official API
included when it was the default (you too: sign back in through the new one to
keep reaching this page). Their data stays where it was and comes back when that
backend is the default again.

The sign-in and sign-up forms let each user pick where to sign in: this
instance's default first when you set one, then the official Nuvio server, which
is always on offer. Next to your default, accounts on the official server sign
in like any other backend's: kept apart, never admins, and refused while the
instance is locked.

**Allow custom backends** (off by default, or on from the first boot with
`NUVIO_ALLOW_CUSTOM_BACKENDS=true`) adds **Custom backend** to that choice,
where a user types a backend URL and its key (or leaves the key empty for a
Nuvio self-hosted server, as above; that lookup goes through the same address
checks as everything else a user's backend gets). Turning it off signs out every
session on a custom backend on its next request.

**Seen backends** lists every custom backend someone signed in through, by URL:
how many distinct accounts used it, and when it was first and last used. The
admins are notified the first time a new one shows up. **Ban** refuses sign-in
through it and ends every session on it at once, the background Nuvio sync
included; **Unban** allows sign-in again and signs nobody back in.

What a custom backend can and cannot do is in [Security](security).

### Built-in backend

This server is also a Nuvio backend of its own: the same HTTP API as
`api.nuvio.tv` (auth, profiles, addons, library, progress, history, settings,
collections, avatars, health), answered from its SQLite. Its base URL is
`https://<this instance>/api/nuvio`, and it has its own **publishable key**,
generated once and shown on the **Built-in backend** card with copy buttons,
next to its account count. The key is public, like any Supabase publishable key:
it only says which backend a client means, the access token says who is calling.

To make it the default, create your own account on it from the card first (admin
emails can't sign up through its API, see [Security](security)), then press
**Use as the default backend**. That is the same switch as typing it into
**Default backend**: everyone on the previous default is signed out and signs up
again here, starting with an empty library, since data on this server is kept
per backend. While it is the default, the server calls it in-process, not over
the network, so it works behind any reverse proxy. Other instances (and any app
that lets you set a Supabase URL and key) can point at it like any custom
backend; those requests do come in over HTTP.

Sign-up and sign-in on it obey the lock and the allowlist, and are rate-limited
like the app's own forms. While it is the default and SMTP is set up
(Notifications), its users get **Forgot password?** on the sign-in page, and the
card's **Email confirmation** switch can make new accounts confirm their address
before they sign in (off by default; accounts that already exist stay
confirmed). Its users can delete their own account, and everything in it, from
Account → Overview. Everything it holds lives in the `backend_*` tables of the
same SQLite file, so the data volume backup covers it.

## Dashboard

Everything on it is an SQL aggregate over data this server already stores; no
number comes from Nuvio. Each block streams on its own, so a slow one never
holds up the rest. Days are UTC. A person is counted by their folded email.

**Key numbers**, each against the period before it:

- **Active yesterday / last 7 days / last 30 days**: distinct people with a
  sign-in or any signed-in request in that many complete UTC days (today, still
  running, is left out so the comparison is like for like). A signed-in request
  writes one `active` row per person per day: the request hook keeps a set of
  who it has seen today in memory and a unique index catches the rest, so this
  is one write per person per day, not per request.
- **New accounts**: people whose first sign-in on this server falls in the last
  30 days. An existing Nuvio account signing in here for the first time counts;
  this server cannot tell a Nuvio sign-up from a first visit.
- **Accounts**: everyone who ever signed in here, with the number of signed-in
  devices (sessions used in the last 30 days).
- **Videos played** and **Hours watched**: watch-progress rows last played in
  the last 7 days, and the positions reached on them (capped at the duration).
  Only the latest state of each video is stored, so a video played on Monday and
  again on Friday counts once, on Friday. An episode marked as watched (its
  position written exactly at its duration) is neither a play nor watch time:
  marking a season would otherwise add a whole season in one click. Treat it as
  "how much was watched", not as an exact play log.

**Most watched this week**: titles with progress or history in the last 7 days,
ranked by how many accounts played them, named from the library or history
records. **Returning and new people**: everyone active in each of the last eight
7-day blocks, split by whether it was their first block on this server.

Below a **Last 30 / 90 days** switch that scopes every chart under it: active
people per day (the headline is the busiest day), then sign-ins, new accounts,
and videos played per day with the accounts behind them (each headline is the
total over the window, not a daily figure).

Days with nothing are drawn as gaps rather than skipped: a chart built only from
the days that have rows draws a quiet week as a continuous line and
misrepresents it. Each bar names its own day and value, and **Show the numbers**
opens every chart as a table.

The sign-in table (one row per person, newest first) closes the tab.

## Notifications

The server records a notification when something needs an admin, for now the
first sign-in through a custom backend nobody used before. Each one is stored as
a code plus its data and worded in your language on the page; it links to the
Backends tab. Read state is per admin: marking one read, or all of them, leaves
the other admins' copies unread. The unread count is on the tab.

**Email me notifications** is a per-admin opt-in (off by default), keyed by the
admin's email. Every admin who turned it on gets each new notification by email
(in English), through the SMTP server below. Without SMTP nothing is sent and
the notification is still recorded. Notifications older than 90 days are pruned
when a new one arrives.

## Email (SMTP)

The **Settings** tab holds the SMTP server this instance sends mail through:
host, port, encryption (**None**, **STARTTLS** or **TLS** for implicit TLS, the
usual 587 / 465 split), an optional username and password, and the from address.
Host, port and from address are validated on the server; connecting times out
after 10 seconds, the greeting after 10 and an idle socket after 20.

The password is encrypted at rest (AES-256-GCM with a key derived from the
session secret, separate from the session tokens' key) and never sent back to
the browser: the form only says one is saved. Leave the field empty to keep it,
type a new one to replace it, or tick **Remove the saved password**. Changing
`NUVIO_SESSION_SECRET` makes the saved password unreadable; save it again.

**Send test email** sends to your own address with the saved settings and says
what went wrong when it fails: refused credentials, no connection, a timeout, a
rejected message. The details stay in the server log.

## Storage

SQLite (`bun:sqlite`) under `NUVIO_DATA_DIR`, defaulting to `data` — which is
`/app/data` in the container. Its tables:

- `sign_ins` — one row per **person**: first seen, last seen, and a count.
- `sign_in_events`: the dashboard's event log, one `sign_in` row per sign-in and
  at most one `active` row per person per day. A summary cannot answer "when".
  Pruned to the last 90 days on write, so an instance that runs for years does
  not accumulate an unbounded log.
- `allowlist` — who may sign in while the instance is locked, and who added
  them.
- `settings`: the lock flag, the backend policy (custom backends allowed, the
  default backend's URL and key) and the SMTP settings (password encrypted).
- `admin_notifications` (code, data, time, which admins read it) and
  `admin_preferences` (each admin's email opt-in).
- `custom_backends` and `custom_backend_accounts`: the backends users signed in
  through, the distinct accounts each one had, and which are banned.
- `backend_*`: the built-in backend's accounts, sessions (refresh tokens
  hashed), emailed-link tokens (hashed), and its users' profiles, addons,
  library, progress, history, settings blobs and collections, plus one event
  table per synced collection for the delta cursors. Its publishable key is in
  `settings`.

Emails are stored folded to lowercase, because that is the only way an allowlist
typed by a human matches what the auth provider hands back.

**Mount a volume at `/app/data`** or all of it resets when the container is
recreated.

## When the database is unavailable

If the directory is unwritable, the feature degrades to "no metrics, no lock"
rather than returning a 500 for every request. The failure is logged once, and
the hot paths stop trying.

Failing open here is the coherent choice rather than a hole: the lock is stored
_in_ that database, so no database means nobody ever turned it on. The admin
page itself still fails loudly — there, the error is the answer you wanted.

## What is not here

Per-user content. The admin page knows an email, a user id and some timestamps,
and aggregates over library, progress and history (counts, and the titles most
accounts played). It never shows one person's library, progress or history.
