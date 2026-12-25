# The app's API

The native Android app (its own repository, `cinevo-android`) reads and writes
through `/api/app/v1`. The routes are thin: each calls the same helpers a page's
load does, so the site and the app can't disagree. Addon URLs, which carry the
account's debrid key, stay on the server; the app only gets the links to play.

## Conventions

- **Session**: the same signed cookie as the site (`nuvio_session`), set by
  signing in. The app keeps it like a browser would.
- **Failures** are `{ "error": "<code>" }` with a status, never text: the app
  words them in the phone's language. `401 signed_out`, `403` when access ended,
  `400 bad_request`, `429 throttled`, `502 addon` (an addon didn't answer).
- Nothing is cached by the way: every answer is `no-store`.
- **Old versions are turned away.** An app whose version (`CinevoApp/x.y.z` in
  its user agent) is behind the published `android.json` gets
  `426 update_required` from every route but `sync`, so nothing watched on it is
  lost. The rule is in `src/lib/server/app-gate.ts`.
- **Versioning**: someone may still update in the middle of a film. Add fields
  freely; a field removed or given another meaning needs a `/v2`.

## Routes

| Route                   | Method | What                                                              |
| ----------------------- | ------ | ----------------------------------------------------------------- |
| `session`               | GET    | Who is signed in, their access and their playback settings        |
| `session`               | POST   | Sign in: `{ email, password }`                                    |
| `session`               | DELETE | Sign out                                                          |
| `link`                  | POST   | A QR code and short code for a phone to approve, and its secret   |
| `link/status`           | POST   | `{ secret }`: whether it was approved, which then signs in        |
| `home`                  | GET    | Continue watching, and the catalog rows to ask for                |
| `catalog`               | GET    | One page of a catalog: `addon`, `type`, `id`, `genre`, `skip`     |
| `search`                | GET    | `q` searches; without it, `type`, `genre` and `released` browse   |
| `title/[type]/[id]`     | GET    | A title, its episodes, progress, and whether it's in the library  |
| `similar/[type]/[id]`   | GET    | Titles like it                                                    |
| `streams/[type]/[id]`   | GET    | The sources of a film or an episode (`id` is the video's)         |
| `subtitles/[type]/[id]` | GET    | Its subtitles, each with the release it was made for, where known |
| `playback/[type]/[id]`  | GET    | Where to resume, intro and credits, and the next episode          |
| `library`               | GET    | Saved titles and how far each one is                              |
| `sync`                  | POST   | Progress, library and history writes, in the sync store's batches |
| `voucher`               | POST   | `{ code }`: adds a voucher's days                                 |

Google sign-in uses the site's own routes, `/auth/google/app/*`
(`docs/android.md`). The app checks `/apk/version` for updates.

Deploy the server before publishing an app that needs a new route.
