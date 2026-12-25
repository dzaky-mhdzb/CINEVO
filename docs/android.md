# Android app

> **Version 2 is a native app** in its own repository, `cinevo-android`, with
> the same application id and signing key; it talks to `docs/app-api.md`. This
> page describes the WebView app in `android/` (1.x), which it replaces. What
> still holds for both: the Google sign-in steps, the signing key, and
> publishing an APK on the server.

The Android app (`android/`) is the web app in a WebView, one APK for phones and
Android TV, with what a browser tab can't do:

- Back (a remote's or a gesture) goes to the page first: it closes what is open,
  goes back, and from home (or the first sign-in page) returns to the launcher.
- Video goes full screen, on its side on a phone. The screen stays on while a
  video plays; leaving the app pauses it.
- On a phone the page shrinks above the keyboard, so a field stays in view.
- Downloads for offline viewing work as on the site, and play inside the app.
- If the page crashes (a TV box short of memory), it starts again at home
  instead of the app closing.
- A newer APK on the server is offered on launch.

On a TV it opens in TV mode (it says "Android TV" in its user agent), full
screen. On a phone it keeps the status and navigation bars and sits clear of
them. It opens the server named in `BASE_URL` (`android/app/build.gradle.kts`);
pages of other hosts open outside it.

It is not on the Play Store. Phones and TVs get it from the server itself:

- In a browser on Android, the account menu has "Download the app", and
  **Install app** (on a phone: the Account tab) offers "Android app" next to the
  web app. A TV in TV mode also shows a "Get the CINEVO app for this TV" banner
  on Home. Only a browser on Android sees these: a Samsung or LG TV, or an
  iPhone, can't install an APK. Inside the app, none of them shows.
- Or, on a TV, install Downloader and enter `cinevo.my.id/apk`.

Google refuses to sign in inside a WebView, so the app signs in with Google
through the phone's browser (app 1.1.0 and later, on a phone):

1. "Continue with Google" in the app posts to `/auth/google/app/start`, which
   keeps a fresh verifier in the WebView's cookie and answers with
   `/auth/google?app=<challenge>` (the verifier's SHA-256).
2. The app opens that in the phone's browser (`CinevoAndroid.openInBrowser`).
   Google signs in there as usual; the callback leaves the browser signed out
   and parks the session behind a one-time code (`AppHandoffs`, in memory, five
   minutes), then sends the browser to `/open-app?code=…`.
3. `/open-app` opens `cinevo://google?code=…` (an intent link), which brings the
   app forward. The app loads `/auth/google/app/finish?code=…`, and the code
   with the WebView's verifier signs it in.

The code is no use without that verifier, so another app answering the
`cinevo://` link, or someone sending a crafted sign-in link, gets nothing. With
a debug and a release build both installed, Android asks which app opens the
link: only the one that started the sign-in can finish it.

On a TV "Continue with Google" stays hidden: it signs in with the QR code, and
the phone that approves can sign in with Google first. Older apps (1.0.x) don't
show the button either; they keep the QR page's "Approve in this phone's
browser", which opens the code in the phone's own browser.

## Building

Needs a JDK 17+ and the Android SDK (`platforms;android-36`); Gradle comes with
the wrapper.

```sh
cd android
./gradlew assembleRelease
```

`local.properties` says where the SDK is (`sdk.dir=C\:/Users/.../Android/Sdk`).

A debug build (`./gradlew assembleDebug`, package `id.my.cinevo.app.debug`, so
it installs beside the real one) opens `http://localhost:5173/` instead, the dev
server on this computer, reached from an emulator or a phone on USB through
`adb reverse tcp:5173 tcp:5173`. `-Pcinevo.debugUrl=http://localhost:3000/`
picks another port. Its WebView can be inspected from `chrome://inspect`.

The release is signed with a key kept outside the repository, at
`~/.cinevo/android/` (`cinevo-release.jks` and `keystore.properties`), or
wherever `CINEVO_KEYSTORE_PROPERTIES` points. **Back that folder up.** An APK
signed with another key can't update the installed one: every phone and TV would
have to uninstall first, losing its sign-in and its downloads.

## Publishing a version

1. Raise `versionCode` (by one) and `versionName` in
   `android/app/build.gradle.kts`, then build.
2. Copy the APK and its version into the server's data dir, under `apps/`:

   ```sh
   scp android/app/build/outputs/apk/release/app-release.apk you@your-server:cinevo.apk
   ssh you@your-server '
     echo "{\"versionCode\":2,\"versionName\":\"1.0.1\"}" > android.json &&
     sudo install -d -o 10001 -g 10001 CINEVO/data/apps &&
     sudo install -m 644 -o 10001 -g 10001 cinevo.apk android.json CINEVO/data/apps/ &&
     rm cinevo.apk android.json'
   ```

   `data/` belongs to the container's user, `10001` (see `docs/deploy-vps.md`),
   so the files go in with `sudo install` as that user.

   `versionName` is shown to people and names the downloaded file: letters,
   digits, `.`, `_` and `-` only, or the server names it by `versionCode`.

The server serves them at `/apk` and `/apk/version`; no rebuild or restart.
Installed apps compare `versionCode` on their next launch and offer the update.

**Publishing locks out every older version at once.** The server turns away an
app whose version name is behind the published one: the native app shows its
update screen, version 1 is sent to `/update`. Publish only a tested APK, and
put the file in place before `android.json`. A film downloaded with 2.0.1 or
older still plays without a connection, since nothing asks the server then.

They stream it straight into the system installer, which installs it only if it
is this app, signed with the same key, and asks first.

Most changes need no new APK at all: the app loads the site, so a web deploy
reaches it straight away. A new APK is for the app itself (`android/`).
