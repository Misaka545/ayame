# Releasing Ayame

## Version

`package.json` holds the only version number. Change it with

```sh
npm version minor   # or patch / major
```

which also updates `desktop/wails.json` and makes a commit and a `vX.Y.Z`
tag. Android derives its version name and code from `package.json` when it
builds.

Every change bumps the version, in the same commit, by what it does:

| Change | Bump | Example |
| --- | --- | --- |
| Bug or layout fix | patch | 0.3.0 → 0.3.1 |
| New feature or setting, still compatible | minor | 0.3.1 → 0.4.0 |
| Breaking: a sync protocol older apps can't talk to, a database or backup format they can't read, a removed feature | major (minor while on 0.x, said in the commit) | 0.4.0 → 1.0.0 |

A commit with several kinds of change takes the highest. Changes that leave the
shipped apps the same (CI, docs, tests, scripts) don't bump the version. To bump without a
commit or tag (when the bump goes into a change's own commit), add
`--no-git-tag-version`; only push a `v*` tag for an actual release.

## Builds

Pushing a `v*` tag runs the CI workflow (`.github/workflows/ci.yml`): it lints
and tests, then builds the Windows installer and the Android APK and attaches
both to a draft release of that tag. Check the draft, write the notes, and
publish it.

### Secrets the release jobs need

Add these in GitHub → Settings → Secrets and variables → Actions:

| Secret | What |
|---|---|
| `AYAME_KEYSTORE_BASE64` | the release keystore, base64-encoded (`base64 -w0 ayame-release.jks`) |
| `AYAME_KEYSTORE_PASSWORD`, `AYAME_KEY_PASSWORD` | its passwords (in `android/keystore.properties`) |
| `AYAME_KEY_ALIAS` | `ayame` |
| `VITE_GOOGLE_DESKTOP_CLIENT_ID`, `VITE_GOOGLE_DESKTOP_CLIENT_SECRET`, `VITE_GOOGLE_ANDROID_CLIENT_ID` | the OAuth clients from `.env.local` |

Without the keystore secrets the APK comes out unsigned (and is named so).

## The Android signing key

Release APKs are signed with the key in `ayame-release.jks`; its location and
passwords are in `android/keystore.properties`, which is never committed.

- **Back it up** somewhere safe (a password manager, an encrypted drive).
  Android installs an update only over an app signed with the same key. If the
  key is lost, people have to uninstall Ayame (and lose its data) to install a
  newer version.
- Debug APKs (`npm run android:build`) use Android Studio's debug key, so a
  debug build and a release build can't be installed over each other.

Build a signed APK locally with `npm run android:release`; it is written to
`android/app/build/outputs/apk/release/app-release.apk`.

## Google sign-in for everyone

Until the OAuth consent screen is published, only the test users listed in
Google Cloud can connect Drive. To open it to everyone:

1. **Android client for the release key.** In Google Cloud → APIs & Services →
   Credentials, add an Android OAuth client (or a second SHA-1 to the existing
   one) for package `app.ayame.tracker` with the release key's SHA-1:
   `keytool -list -v -keystore ayame-release.jks -alias ayame`.
2. **Privacy policy page.** Publish `docs/privacy.md` with GitHub Pages
   (Settings → Pages → Deploy from branch `main`, folder `/docs`). It is then
   at `https://<user>.github.io/ayame/privacy`.
3. **Branding.** On the OAuth consent screen (Google Auth Platform → Branding)
   set the app name, logo, support email, home page
   (`https://github.com/<user>/ayame`) and the privacy policy URL, and add the
   domain under authorized domains. Google asks you to prove you own that
   domain in Search Console.
4. **Data access.** The only scope is `.../auth/drive.appdata`. Write a short
   justification: "Stores the user's own encrypted cover and library backups
   in the app's hidden folder."
5. **Publish.** Audience → Publish app. If Google asks for verification of the
   scope or branding, it reviews the app (this can take days to weeks) and may
   ask for a short video of the sign-in flow.

For Google Play (the app bundle CI builds, and what is left before a first upload), see [google-play.md](google-play.md).
