# TODO

## Open

- [ ] **TV mode: try it on a real TV with a remote.** Phase 1 of TV support
      (`#lib/tv`): arrow keys move focus to the nearest control (rails keep Left
      / Right for their own row), a big focus ring, the window follows focus,
      Back (GoBack / Tizen 10009 / webOS 461 / Backspace) closes an open
      overlay, then the player's controls, then goes back. Player: OK plays /
      pauses, Up / Down bring up the controls, media keys work. On by UA
      detection or Settings → Appearance → TV mode (per browser). Checked with a
      keyboard in a dev instance with a real addon; unit-tested. Not done: a
      real TV browser (Tizen, webOS, Android TV), its codecs, and an e2e spec
      (needs Docker). The 10-foot look (`layout.css`, TV mode section): one root
      size scales the UI ~1.35x, 5% overscan gutters, one white focus ring, the
      focused poster lifts, the hero stays whole while its buttons have focus,
      the detail page's Back button hides. Written without `:focus-visible` /
      `:has()` for old TV browsers: check one. Not done: the player's own bars
      still sit near the screen edge. Next: the Android app's first real-TV test
      (below).

- [ ] **Android app: try it on a real TV and phone.** `android/` wraps the site
      in a WebView, one APK for phones and Android TV (leanback launcher and
      banner; TV mode by user agent; Back through the page; full-screen video,
      landscape on a phone; screen kept on while playing via
      `window.CinevoAndroid`; self-update from `/apk/version`). The APK is
      served from `<data>/apps/` at `/apk`; a browser on Android sees "Download
      the app" in the account menu, and a TV a banner on Home
      (`tv-app-banner.svelte`). Built and signed here; checked on Android 16 TV
      and phone emulators (sign-in, Back, downloads with picked subtitles, full
      screen, the keyboard, a self-update from 1.0.0 to 1.0.1, a crashed
      renderer; a 10-bit HEVC file won't play in the emulator's WebView). Not
      done: a real TV and phone, a remote's media keys inside the WebView, phase
      2 (a native ExoPlayer for the codecs the WebView can't play). How to
      publish a version: `docs/android.md`.
- [ ] **Android app: Google sign-in through the phone's browser.** App 1.1.0
      shows "Continue with Google" on a phone: the browser signs in, then hands
      the session back over `cinevo://google` with a PKCE-style verifier the
      WebView keeps (`docs/android.md`). Unit-tested on the server; not yet
      tried on a device: build and publish 1.1.0, then check Chrome and Samsung
      Internet open the app from `/open-app`, a process killed while in the
      browser, and an expired or reused code.

- [ ] **QR sign-in: try it with a real phone camera and a real TV.** A TV or
      laptop opens `/auth/qr` (a TV in TV mode lands there from the sign-in
      page; a laptop has the "Sign in with a QR code" button), shows a QR and an
      8-letter code; a phone signed in to this server opens `/link?code=…` (or
      Account → "Sign in a TV or computer" and types it), taps Approve, and the
      device's 2 s poll of `/auth/qr/status` signs it in with a session of its
      own (`BuiltInBackend.deviceSignIn`, never a copy of the phone's rotating
      tokens). Codes live 10 min, in memory (`#lib/device-link`), handed out
      once; rate-limited per address and per account. Only for accounts on the
      built-in backend (the live default). Checked end to end on a dev instance
      (curl as the TV, the browser as the phone, and the reverse); unit-tested.
      Not done: an e2e spec, a real camera scan, `NUVIO_PUBLIC_URL` set on the
      VPS so the QR points at cinevo.my.id (it falls back to the request's
      origin).

- [ ] **One profile per account: watch the merge on the live site.** The picker
      is gone; a fresh account gets profile 1 named after it, and a built-in
      account with more profiles has them folded into profile 1 on its next
      visit (library/progress/history newer-wins, own addons, collections), then
      deleted (`#lib/userdata/single-profile.ts`, unit-tested; checked on a
      throwaway dev instance with three seeded profiles and a fresh sign-up).
      Not done: the e2e run (needs Docker), and a look at the VPS log for
      `Merged profiles into the main one` / `Profile merge failed` after deploy.
- [ ] **Google sign-in: try the Google-only rule on the live site.** A
      Google-linked account refuses the password grant (`google_account`), gets
      no reset email, can't change its password, and confirms deleting itself
      with its email; password accounts change their password under Account →
      Overview (current password checked, 5 tries per 15 minutes). Unit-tested,
      and checked at 375 px on a dev server with a hand-linked account. Not
      tried: the same on cinevo.my.id with a real Google login, and no e2e spec
      covers either (Google can't be scripted; e2e needs Docker).
- [ ] **Phone audio: confirm the stereo dubs on a real phone.** A lossy track
      mastered hot decodes past full scale, and a phone clips it; Chrome's own
      fold of 5.1 to stereo made it worse (the center, surrounds and LFE added
      into each side with no headroom). The in-browser fix folds surround itself
      wherever Web Audio reports two output channels, and on a touch-first
      device (`pointer: coarse`) re-encodes every track it takes over through
      the limiter (peaks at -2 dBFS), stereo dubs included.
      `silent-audio.spec.ts` checks MSE gets stereo for `aac-surround.mkv`,
      `audio-headroom.spec.ts` that a phone plays both hot dubs of
      `dual-aac-hot.mkv` under 0.9, and the volume boost's worklet limits after
      its gain. The English AAC 5.1 dub of an anime BluRay rip (My Hero Academia
      S1E1) now plays clean on Android Chrome. Not tried on a phone: its
      Japanese and Italian AAC 2.0 dubs, that the start and seeks stay quick
      with the extra decode and encode, and the boost at 300%.
- [ ] **Payments: try BinderPay's sandbox for real.** Packages, the checkout,
      the webhook and the status check are unit-tested against a faked
      BinderPay, and `cinevo-payments.spec.ts` covers prices, discounts and
      maintenance mode, but nothing has talked to `api-sandbox.binderpay.id`
      yet. With a real partner ID and the public key registered: a 1-day
      checkout opens BinderPay's page, paying in the sandbox adds the day and
      marks the order **Paid**, an expired link closes the order. Unknown until
      then: which body BinderPay hashes when signing a GET (`binderpay.ts` tries
      `""`, then `{}` on a 401), and whether its webhook carries `link_id` /
      `external_id` as the docs show.
- [ ] **Payments: the free month, discount codes and the order popup on the live
      site.** An admin switch (Payments tab, "Require payment") turns the
      service free: no access period locks anyone out and nothing is on sale;
      periods keep running, so switching back brings the paid system as it was.
      Discount codes (Vouchers tab, "Discount on a package", 1–90 %) come off
      one package at checkout, never below Rp1,000; a checkout holds its code,
      and an order that expires or is cancelled gives it back. Picking a package
      opens the order to confirm, with the code field, before BinderPay.
      Unit-tested, and `cinevo-payments.spec.ts` covers the popup, a code and
      the switch. Not tried: a real BinderPay checkout at the discounted amount.
- [ ] **Watch party: try it on real sources and devices.** `watch-party.spec.ts`
      runs a host and an account-less guest against the image with a local WebM:
      join, follow a pause and a seek, a guest's play undone, then let through
      once the host allows it, and the end. Not tried: a real debrid MKV through
      the relay (seeking a multi-GB file, the in-browser fix on the guest's
      side), several guests at once on a home upload, a guest on Safari and on
      an iPhone (play after joining, the WebKit fix path), and the host moving
      to the next episode with guests in. HLS sources are refused: sharing one
      would need the relay to rewrite playlists and carry their segments.
      Nothing caps how much video one party's link pulls through the server
      beyond the 20-guest limit.
- [ ] **Desktop downloads: run them for real, on every OS.** The server-side
      queue is unit-tested against a temp folder and a fake host (direct file,
      pause / resume from disk, a quit mid-download, HLS, owner isolation); none
      of it ran inside the app. Check on macOS, Windows and Linux: a download
      lands in the videos folder (`Utils.paths.videos`, `%USERPROFILE%\Videos`
      ignores a OneDrive-redirected Videos), plays in the window with seeking
      and its subtitles, an mpv-only one opens in mpv from the file
      (`nuvio-download:`, both the separate window and the in-window engine),
      **Open folder** opens it, quitting mid-download resumes on relaunch,
      **Change folder** opens the system's folder picker and the app comes back
      on the new folder (and **Use the default folder** back again), a source
      whose addon sends `proxyHeaders` downloads. `desktop-downloads.spec.ts`
      covers the server side in the image (a second container on :3017).
- [ ] **Volume boost in the desktop app: confirm the fix.** Both suspects were
      real. WebKit hands Web Audio silence from an MSE (`blob:`) source
      (measured in Playwright's WebKit: rms 0 while playing; a direct file and
      Chromium are fine), so boost now refuses an MSE source in WebKit
      (`boostSilences`), with the "unavailable" toast. The `AudioContext` is now
      made inside the gesture and the video is routed only once it runs; a
      restored boost that can't run waits for the next tap or key. Check in the
      app: a direct file boosts, an HLS / in-browser-fix source says unavailable
      and keeps its sound, and a reload with a saved boost keeps the sound until
      the first click.

- [ ] **Desktop app: other platforms, signing, releases.** Only macOS arm64 was
      run: the bundled server starts, the window loads it, and sign-in offers
      Nuvio and a custom backend. Untested: signing in from the app, Windows
      (WebView2) and Linux (WebKitGTK) builds, a click on an external link
      reaching the system browser (the blocked navigation was seen in the log
      only), playback in WKWebView / WebKitGTK. Signing (macOS app, nested mpv
      dylibs, DMG; the Windows Setup exe), notarization, release assets and the
      updater (a check every 6 h, "Restart to Update" in the app menu) are wired
      and were dry-run locally with stub `codesign` / `xcrun`, but have never
      run on a real release. Signing is commented out until there's an Apple
      Developer account: uncomment it (`docs/desktop.md` says where), add the
      secrets, then cut a release. A `.pfx` may not be obtainable for Windows
      (HSM-bound since 2023); Azure Trusted Signing would replace that step. The
      `Desktop` workflow hasn't run yet: the first run tells whether Windows and
      Linux build at all.
- [ ] **Desktop in-window mpv (macOS): try it on real sources.** libmpv draws
      under the page, under the web player's own control row: volume slider and
      boost (mpv's volume up to 300%, no limiter, so a loud track can clip),
      speed, the audio menu and the subtitle panel over mpv's `track-list`
      (addon subtitles added on demand with `sub-add`, timing as `sub-delay`,
      appearance as `sub-*`), the viewer's audio and subtitle languages applied
      once the tracks are known, skip intro, intro / credits on the scrub bar,
      credits starting up next, next episode and episodes. The commands and the
      `track-list` / `sub-add` shapes were checked against mpv 0.41 (the bundled
      libmpv's version) over IPC; `e2e/desktop-mpv.spec.ts` drives the controls
      against a faked engine. Not run in the app itself. Playing holds a
      display-sleep assertion (released on pause, end, close): confirm it shows
      in `pmset -g assertions` mid-playback. Still missing: the info overlay,
      the saved per-title audio track and boost, ASS styling overrides, and any
      Windows / Linux equivalent. OpenGL is deprecated on macOS.
- [ ] **Desktop mpv fallback: play a real unplayable source.** Bundling (macOS
      arm64) and discovery were run; the hand-off itself wasn't: open a source
      the web view refuses and check mpv opens at the saved position, progress
      lands, and reopening works, a source needing the addon's `proxyHeaders`
      plays (sent as `--http-header-fields-append`, `change-list` in the
      engine), and the addon subtitles load (`--sub-files-append`, the preferred
      language first, ten at most; whether the engine selects one on its own is
      unknown). Not built: an Intel build for macOS 14. Untested: Windows
      named-pipe IPC.
- [ ] **Custom backends: email confirmation on a real self-hosted backend.** Run
      against a local `NuvioMedia/self-host` (local mode, GoTrue 2.189) reached
      at a LAN address (`http://192.168.…`) from inside the container, with an
      empty key read from its `/.well-known/nuvio` (a legacy anon JWT): sign-in,
      sign-up through the app, a profile and its avatar, a library write
      mirrored by the background sync, a token refresh past a 60 s JWT, **Test
      connection**, and the same flows through a 308 redirect all work.
      `e2e/custom-backend.spec.ts` passes. Untried: sign-up with confirmation
      required, since local mode runs no mail service.
- [ ] **Built-in backend: try real clients, check the proxy.** `/api/nuvio` is
      contract-tested with the app's own `NuvioClient` in-process, and
      `e2e/built-in-backend.spec.ts` passes. Point the official Nuvio mobile/TV
      apps at it if they let you set a Supabase URL and key, and a `supabase-js`
      / `supabase-kt` client (their auth error parsing,
      `Authorization: Bearer <publishable key>` as anonymous). Confirm another
      instance reaching it over HTTP behind a reverse proxy (the instance's own
      default never self-calls: it routes in-process), and that `ORIGIN` gives
      the card the public URL there. Account deletion (`DELETE /user`) is
      unit-tested only. supabase-js 2 was run against the compiled image with
      SMTP to Mailpit: sign-up with and without confirmation, password sign-in
      and its `AuthApiError` codes, refresh rotation, the 10 s reuse grace (and
      the family revoked after it, as `session_not_found`),
      `resetPasswordForEmail` then `verifyOtp({ type: "recovery", token_hash })`
      from the emailed link, `updateUser({ password })`, and
      `verifyOtp({ type: "signup" })`. Still untried: a real mail provider, and
      the emailed links opened in a browser through the reset / confirm pages.
      `e2e/built-in-backend.spec.ts` covers deletion and the Forgot password
      page.
- [ ] **Admin SMTP and dashboard: a real provider, a real phone.** STARTTLS on
      587 and implicit TLS on 465 both send from the compiled image (to Mailpit
      behind a test CA, certificate checked); a real provider's auth is untried.
      The dashboard has no page scroll or console error at 390, 1440 and 3440 px
      in Playwright. On a phone the tab strip scrolls but clips right at the
      Notifications edge, so Settings (SMTP) shows no hint that it's there:
      decide whether it wraps or becomes nav cards.
- [ ] **Mobile shell: verify on real phones.** Bottom tab bar, search-pill
      header, grouped settings list, two-column profile picker, safe-area insets
      (`viewport-fit=cover`), pull to refresh in the installed app (passes on
      the iOS simulator through `bun run test:ios`, not yet on a device), the
      Android status bar taking the app's mode, not the phone's (the meta is
      checked in Chromium only) and the player's auto fullscreen + landscape
      lock (following how the phone is held once turned, off `devicemotion`)
      have only been type-checked and lint-checked, never run signed in on a
      device. iOS Safari has no element fullscreen or orientation lock, so the
      player part is Android-only there. The player's touch gestures (double-tap
      seek, hold for 2x, swipe volume / brightness) are unit-tested only. iOS
      ignores `video.volume`, so the volume swipe moves the bar there and
      nothing else; brightness is a CSS filter on the video, not the screen
      backlight.
- [ ] **External player setting: confirm the apps open on real devices.** The
      VLC / Infuse / Outplayer / VidHub / IINA links copy stremio-core's schemes
      and are only checked as `href`s. Outplayer's form drops `http` vs `https`.
      An iPad in desktop mode reports as a Mac, so it only gets the Mac apps
      (Infuse, VidHub).
- [ ] **Install app dialog: try it in Safari on a real Mac.**
      `e2e/install-app.spec.ts` passes. Safari sends no architecture hint, so it
      gets the Apple Silicon build.
- [ ] **Redis cache: watch it on a real instance.** `NUVIO_REDIS_URL` moves the
      server cache (addon answers but stream lists, manifests, TVmaze, profiles,
      avatars, layout settings, home layout, collections, last-played links)
      from memory to Redis; e2e runs with it. Check on the deployed instance
      that the first load after a redeploy no longer asks every addon, that a
      Trakt-style catalog's 10 minutes isn't too stale, and that "reuse last
      link" picks up a link played on another device.
- [ ] **Addon browse page: try it on a phone.** `e2e/addons-browse.spec.ts` and
      its `a11y.spec.ts` pages pass (against the live Community directory at
      `v3-cinemeta.strem.io`). Check the filter sheet, the details page's
      background art and Install / Uninstall / Undo on a real phone.
- [ ] **Subtitle picker: try it on a real phone in fullscreen.** Now a popover
      off the control bar's CC button, like the audio menu, capped to the height
      above it. Checked in Playwright's harness only, where the inline player is
      short.
- [ ] **Embedded subtitles: confirm on real streams.** HLS renditions, a file's
      own text tracks and the in-browser fix's Matroska text subtitles are
      listed off `video.textTracks`; only the parsing is unit-tested. Check an
      HLS stream with subtitle renditions (hls.js and Safari), and an MKV with
      SRT and ASS tracks through the fix (cues fill in as playback moves, the
      timing nudge follows). zlib-compressed tracks inflate with
      `DecompressionStream`; a SimpleBlock cue without a duration gets 4s.

- [ ] **In-browser fix: confirm on real debrid hosts.** Proven on local fixtures
      only (H.264 + E-AC-3, HEVC Main10 + DTS, VP9 + AC-3), in Chrome and
      Playwright's Chromium. Unknown: which hosts send CORS headers, how a 60 GB
      remux behaves (MKV cue lookup over the network, `SourceBuffer` quota at 80
      Mbit/s), and Firefox / Safari, where the refused-container path matters
      most. The e2e account has no stream addon, so this needs a real profile.
- [ ] **Audio language: "original" only works off the file's flag.** It picks
      the track a Matroska file flags original, and only when the file goes
      through the in-browser fix (no native `audioTracks`: Chrome, Firefox).
      Safari's native tracks, HLS renditions and unflagged files still fall back
      to the secondary language, then the file's default : the title's original
      language would need TMDB.
- [ ] **MP4 chapter tracks: confirm on files ffmpeg didn't write.** Apple,
      HandBrake and MP4Box output are untested. `stz2` and the chapter track's
      edit list (leading empty edits, first edit's start) are read. A fragmented
      file is covered by its `chpl` (ffmpeg writes one); a chapter track whose
      samples live only in `moof`s is not read, on purpose: it would mean
      walking every fragment of the file.

- [ ] **Bebop stills: confirm in the real profile.** `getMeta` now skips a meta
      whose IMDb / TMDB / Kitsu id contradicts the requested one, which fixes
      the case where an addon ranked above Cinemeta answers `tt0213338` with the
      remake. If the stills are still wrong, the detail URL itself carries the
      remake's id.
- [ ] **Media controls and same-release next: confirm on real devices.** The
      lock screen / media keys (`navigator.mediaSession`) and the next episode
      staying on the same addon `bingeGroup` are only type-checked and
      unit-tested. Check an Android and an iOS lock screen, and a binge on a
      debrid addon that sets `bingeGroup` (Torrentio does).
- [ ] **Review the fr / es / de copy.** 650+ strings, written by a model and
      proofread by a second model pass (about 160 keys fixed: grammar, calques,
      terms aligned). Nobody who speaks those languages has read them yet. Open
      choices: es reads as Spain Spanish (ordenador, vídeo), not neutral; de
      writes episodes "S1 F3"; TheIntroDB's key label is built as name + suffix,
      which reads badly in all three.
- [ ] **Report Bun's embedded-file `Range` bug, then drop the shim.** Bun's own,
      not adapter-bun's: in a `bun build --compile` binary,
      `new Response(Bun.file(embedded))` answers `Range` with the whole file and
      a 200 (a file on disk gets its 206). Still there in Bun 1.4.6-canary, and
      no upstream issue exists yet; the issue text, with a ten-line repro, is
      drafted and waiting to be posted. `e2e/fixtures.ts` serves the fixtures
      with `Range` meanwhile.
