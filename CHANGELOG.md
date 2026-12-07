# Changelog

## Unreleased

CINEVO's first version, forked from
[nuvio-web 1.0.41](https://github.com/zedensix/nuvio-web/blob/main/CHANGELOG.md)
(its changelog covers everything up to the fork).

### Features

- CINEVO branding: name, logo, colours and tagline.
- Built-in account backend: viewers sign up on the server, with a username or
  an email; no outside account needed.
- An access period per account. New sign-ups start with no access (no free
  trial to farm) and are activated with a voucher; the admin can set a trial.
- Add days to every running access period at once, from the Users tab.
- Vouchers: admins generate codes worth a number of days, viewers redeem them
  from their account. An expired account can still sign in, and sees a
  "your access has ended" screen with a voucher box instead of anything to
  watch.
- Admin dashboard on a port of its own, with its own sign-in and session:
  users, vouchers, default addons, backends, notifications and settings.
- Default addons pinned for every profile (`NUVIO_PINNED_ADDONS`).
- Emailed links use `NUVIO_PUBLIC_URL`.

### Removed

- The "Before you start" dialog.
- The Sync, Addons and Integrations settings pages.
- The desktop app download, until this fork publishes its own builds
  (`DESKTOP_RELEASES_URL`).
