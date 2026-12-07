# First run

From an empty server to a playing episode.

## 1. Set up the admin

Before the first start, set three things (see [Configuration](configuration)):

- `NUVIO_DEFAULT_BACKEND=builtin`, so accounts live on this server;
- `NUVIO_SEED_ACCOUNT=admin:<a password>`, which creates that account on boot;
- `NUVIO_ADMIN_EMAILS=admin@cinevo.local`, which makes it the server admin.

A bare username stands for `<username>@cinevo.local`, so the seed above is the
account `admin@cinevo.local`, and the sign-in form takes `admin` on its own.

With `NUVIO_ADMIN_PORT=3001` the dashboard has a port of its own: open
`http://<host>:3001/admin`, and it asks you to sign in there, separately from
the site. Without it, the dashboard is `/admin` on the site's own port.

## 2. Pick the addons

**A server with no addons has nothing to show.** CINEVO renders catalogs,
metadata and streams that addons return; without one the home screen is empty by
construction.

Open the dashboard's **Addons** tab and add the manifest URLs every viewer
should get, or start the server with `NUVIO_PINNED_ADDONS` set. Either way they
are pinned for every profile: always on, listed first, and impossible to remove.
See [Addons](addons).

## 3. Let viewers in

Viewers open the site and **Sign up** with a username or an email. A new account
starts with no access (unless you set a trial in the **Users** tab): it signs in
and asks for a voucher. Generate **Vouchers** and hand them a code (a short one
to let someone try), or set their access period yourself in **Users**
(unlimited, a number of days, or until a date). **Add days to everyone** in the
same tab extends every running period at once.

To keep sign-up closed, lock the instance in **Settings** and add the people you
want to the allowlist, or create their accounts yourself in **Users**.

## 4. Sign in and pick a profile

Sign in with the username (or email) and password. The session is stored in an
`httpOnly` cookie and refreshed on the server when its access token expires.
Signing out clears it.

Each account has up to six profiles, each with its own library, watch progress,
history and settings. After sign-in you get the profile picker; the choice is
remembered in a second cookie, and everything the app shows afterwards is scoped
to it. Switch profile from the avatar menu in the header.

## 5. Find something

The home screen fills in behind skeletons: a hero spotlight, continue watching,
your library, then one row per catalog. **Search** fans out across every addon
that serves a search catalog and, before you type, shows catalog rows to browse;
a row's _See all_ opens **Discover**, the full catalog browser, whose catalog
and genre choices sit in a filters drawer.

## 6. Play it

Open a title, pick an episode if it is a series, and the source drawer lists
every stream the addons returned, annotated with quality, codec, size and
release details parsed out of the addon's own label. Pick one, or set a
preferred resolution in **Settings → Playback** and let auto-pick do it.

The player streams in the tab. From there you can switch audio track and
subtitles, skip an intro, cast to a TV, or hand the stream to an external player
on mobile. See [The player](player), which also lists the keyboard shortcuts.

## If something is wrong

The usual first-run failure is not this app: it is the origin. If pages render
but nothing you change ever saves, read [Configuration](configuration). For
anything else, [Troubleshooting](troubleshooting).
