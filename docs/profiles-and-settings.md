# Profiles and settings

## Profile

Each account has one profile: there is no "who's watching" picker. The app goes
straight in after sign-in, and a shared `/detail/...` link opened while signed
out lands on that title after sign-in.

A new account gets its profile on its first visit, named after the account (the
username, or the part of the email before the @). Change its name, avatar and
colour under **Settings → Profile**, or **Edit profile** in the avatar menu.

An account on the built-in backend that still has more than one profile (made
before the picker was removed) has them folded into the main one on its next
visit: their library, watch progress and history (where two profiles have the
same title, the newer copy wins), their own addons and their collections. The
other profiles are then deleted. It runs once, and a failure leaves everything
in place to try again on the next visit. An account on another Nuvio backend is
never merged: its other apps still use those profiles, and the web app uses the
first one.

### Avatars

A profile's avatar is one of the built-in faces, or a picture of your own by
link: paste an `https://` image address under **Or use an image link** in the
profile settings, and a preview shows what it will look like. A link and a
built-in face replace each other: picking a face clears the link, and a link
wins over a face. Only `https://` links are taken, since the site's own pages
are served over https and a browser blocks plain-http images on them. The
picture loads from wherever the link points, so if that site removes it or
refuses to serve it to other sites, the profile falls back to its colour and
initial.

The built-in faces are DiceBear's
[Moods](https://www.dicebear.com/styles/moods/) style (CC0 1.0), kept as SVG
files in `src/lib/backend/avatars/`. To change the set, edit the seeds in
`scripts/avatars.ts` and run `bun scripts/avatars.ts`. Profiles saved with the
shape avatars of earlier versions show one of the faces instead.

### Addons

Every account gets the same addons: the list the admin pins (see
[Addons](addons)).

## Settings

Settings live on the server, so they follow you between devices. They are split
into sections, each its own page (`/settings/playback`), so it survives
back/forward and can be linked to. Account works the same way
(`/account/history`).

The section switcher lives in the app header: on Settings the main navigation
row slides out and the section row slides in over it, with an × to leave. One
bar's worth of height, and the row you are navigating within is the one under
your cursor. Bare `/settings` is the list of sections, which is what a phone
navigates by: below the `md` breakpoint the header hides its navigation
entirely, and each section has a way back to the list.

### About

Links to the community Discord and the source code on GitHub. Both are set in
`src/lib/core/brand.ts` (`DISCORD_URL`, `SOURCE_URL`); a null `DISCORD_URL`
hides the Discord row.

### Appearance

- **Mode**: light, dark or system.
- **Dark style**: `dim` or `amoled`. AMOLED is true black, for OLED panels.
- **Accent**: blue, violet, green, rose, amber, cyan or neutral.

A change previews immediately and saves in the background. If the save fails the
preview rolls back rather than lying to you about what is stored.

### Home

Which catalogs the home screen shows, and in what order. Each catalog from your
addons is listed with move up / down and a switch to show or hide it; **Reset**
goes back to the default (the first eight catalogs in addon order). Once you
have arranged the list, Home shows up to sixteen rows, since you chose each one.
A catalog from an addon you install later appears at the end until you move it.

The arrangement is stored on the server with the profile's other settings.

### Playback

- **Auto-play next** episode.
- **Preferred quality** for the player's auto-pick: `auto`, `4K`, `1080p`,
  `720p` or `480p`. `auto` means the addons' own order.
- **Subtitle size**, **colour** and **background plate**.
- **Preferred audio language**, picked when a file carries several audio tracks:
  a language, the browser's language, or the file's own default. "Mobile app
  setting" reads the language a Nuvio mobile app saved for the profile, which on
  a CINEVO account is usually none, so it falls back to the file's default.
- **Preferred subtitle language**, auto-selected when a stream has a matching
  track. Empty means off.
- **Watch region** for the "where to watch" lookup, or `auto` to derive it from
  the browser.
- **Reuse last link** and **link cache days** — see [The player](player).

CINEVO has no Sync, Addons or Integrations sections: data lives on the server,
the admin picks the addons, and skip intro and outro use
[TheIntroDB](https://theintrodb.org)'s public keyless tier.

## Accessibility

Every route is checked against WCAG 2 A/AA in CI with axe, including skip links
and focus management on navigation. A violation fails the build rather than
being filed as a follow-up.
