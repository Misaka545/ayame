# Publishing on Google Play

Ayame isn't on Google Play yet. Everything that can be ready without a Play
developer account is: this page lists what's left and the answers to Play's
forms.

## What CI builds

A `v*` tag builds, besides the signed APK for the GitHub release, an
**app bundle** (`app-release.aab`) and R8's **`mapping.txt`**. They're kept
for 90 days as the `ayame-v<version>-play` artifact of that CI run (Actions →
the run → Artifacts). Play takes only the bundle; the mapping turns crash
reports back into readable stack traces (App bundle explorer → Downloads →
ReTrace mapping file).

Already in line with Play's rules (December 2026):

- targets API 36 (Play wants 35 or newer)
- the only native libraries (CameraX's) are aligned for 16 KB pages
- no restricted permissions: no exact alarms, no background location, no
  storage access, no SMS or call log, apart from the one below

## Before the first upload

1. **Turn off the update check in Play installs.** Play doesn't allow an
   app to point people to updates from elsewhere, and Ayame's update check
   (`src/lib/updates.js`) links to the GitHub release. It has to stay quiet
   when Play installed the app (installer `com.android.vending`).
   The same goes for installing updates: remove the
   `REQUEST_INSTALL_PACKAGES` permission from `AndroidManifest.xml` and
   `AppUpdatePlugin` from `MainActivity.java` for the Play build. Play only
   allows that permission for apps whose main purpose is installing apps.
2. **Use Play App Signing** with the existing release key as the *upload
   key*. Play then signs what it ships with its own key.
3. **Add Play's signing certificate to Google sign-in.** Google Drive backup
   signs in with the Android OAuth client, which is tied to a certificate
   SHA-1. Copy the *app signing key* SHA-1 from Play Console (Test and
   release → App integrity) and add a second Android OAuth client for
   `app.ayame.tracker` with it, in the same Google Cloud project. Without
   this, Drive sign-in fails in the Play build only.
4. Pick a different `versionCode` from any APK already given out if needed:
   it comes from the version (0.4.0 → 400) and has to grow with every
   upload.

People who installed the GitHub APK can't update to the Play build in
place (different signature), and the other way round. They'd sync with
the computer, uninstall, install from Play, and pair again.

## Store listing

- **App name:** Ayame
- **Short description** (80 characters max):
  Track anime, manga, films and books on your own devices. No account.
- **Full description:**

  > Ayame keeps track of what you're watching and reading: anime, manga,
  > films and books, with progress, ratings, notes and tags.
  >
  > - Everything stays on your phone. No account, no ads, no analytics.
  > - Find titles and covers from AniList and Open Library, or add your own.
  > - New episodes of airing shows, with a reminder when one is out.
  > - A home-screen widget to add an episode in one tap.
  > - Stats: what you've finished, your weekly pace, and what's left.
  > - Sync with Ayame on your Windows computer over your own Wi-Fi,
  >   encrypted, with nothing in between.
  > - Optional backup to your own Google Drive.
  > - Import from MyAnimeList or AniList.

- **Category:** Entertainment
- **Contact email:** required by Play; a dedicated address is best, since
  it's shown publicly.
- **Privacy policy URL:**
  https://github.com/Misaka545/ayame/blob/main/docs/privacy.md
- **Graphics:** a 512×512 icon, a 1024×500 feature graphic, and at least
  2 phone screenshots (`npm run screens` makes them on the emulator).

## App content answers

- **Ads:** no.
- **Target audience:** 13 and over. Covers and titles come from AniList and Open Library,
  which isn't made for children.
- **Content rating (IARC questionnaire):** *All Other App Types*. The app
  makes no violent, sexual or other mature content of its own; it shows
  titles and covers from AniList and Open Library. People can't talk to or share with each
  other in the app (LAN sync is only between your own devices).
- **Government, financial, health, news:** no.
- **Permissions:** nothing to declare. Camera (scanning the pairing QR
  code) and notifications (new episodes) are ordinary permissions.

## Data safety answers

Play asks what the app sends off the device and to whom.

| Question | Answer |
| --- | --- |
| Does the app collect or share user data? | **Yes**, because of the optional Google Drive backup |
| Data types | *App activity → Other user-generated content* (the library and its covers), only in the Drive backup |
| Collected or shared? | Collected, not shared: it goes to the user's own Drive, at their request |
| Is it processed ephemerally? | No, it's stored in their Drive |
| Required or optional? | Optional: the app works without it |
| Why | App functionality (backup) |
| Encrypted in transit? | Yes (HTTPS to Google; LAN sync is encrypted too) |
| Can people ask for it to be deleted? | Yes: they delete the backup from Drive, or turn backup off in Settings |

Not collected: name, email, contacts, location, device IDs, crash logs or
analytics. Title searches go to AniList or Open Library and the update check goes to
GitHub, but neither carries anything about the user. LAN sync goes only to
the user's own computer.
