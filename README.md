# Ayame

An offline tracker for anime, manga, movies and books. Your library lives on your own devices: no account, no server, no cloud database. It runs in the browser (and installs as a PWA), as a small Windows app, and as an Android app, and the phone syncs with the computer over your home Wi-Fi.

## Features

**Tracking**
- Add entries by hand, or search for them: AniList fills in the title, alias, type, episode/chapter total and cover, Open Library a book's title, author, pages and cover
- Progress, status, rating, notes and tags (AniList genres are added for you)
- Entries complete themselves when progress reaches the total
- Books count pages, chapters or volumes (your pick, per book), with an optional author, a +10 pages button, and the page you're on typed straight on the card
- Movies are simply watched, with a ✓ instead of +1, a rewatch count, the date and the running time
- Progress history for every entry, plus a daily streak
- Undo for deletes and progress changes
- Airing anime added from AniList keep their aired-episode count up to date, with optional Android reminders when a new episode of a show you're watching is out

**Browsing**
- Home: a carousel of random picks from your library, with shuffle. On phones it loops endlessly, plays by itself and pauses when you touch it
- Library: search, combinable filters (status, type, tags) and sorting
- Stats: episodes, chapters, books and movies (with hours watched), a 40-week activity heatmap with your streak, what's left of the entries in progress and about how long it'll take, and status, type, rating and tag breakdowns
- Light theme in soft, warm tones, and a dark theme

**Your data**
- Stored in IndexedDB on the device; works fully offline
- Export and restore the whole library as a JSON file
- Import from MyAnimeList (XML export, `.xml` or `.xml.gz`) or AniList (public list by username), with a preview and duplicate handling
- Optional daily encrypted backup of the library to your own Google Drive from the computer, restorable on any device with the recovery key

**Apps and sync**
- Windows app (Wails, about 13 MB) with a built-in sync server for the local network
- Android app (Capacitor) that pairs with the computer by scanning a QR code in the app's own camera view
- Two-way sync of entries, history and deletions, inside your network only
- Android home-screen widget with what you're watching and reading, each with its cover and a +1 button; at 2×2 it's a grid of covers
- The Windows and Android apps tell you when a newer version is out, checking GitHub's public release list once a day, and install it in one step: the download is checked against the release's SHA-256 first (Windows asks for administrator rights once; Android shows its own install prompt)

## Your data

Your library is saved only on the devices you use.

- **Back up regularly:** Settings → Backup → *Export* downloads a JSON file. *Restore from backup* brings it back, or moves your library to another device.
- **Protect it from cleanup:** Settings → Storage → *Protect* asks the browser not to clear the data when disk space runs low. Installed apps usually get this automatically.
- **Coming from the old cloud version:** open the old (Firebase) version, export your data from Profile, then import the file here.

Of the library features, only search and list import use the internet: search sends the title you type to AniList, or to Open Library for books, the AniList import sends the username, and the MyAnimeList import can send the list's MyAnimeList ids to look up covers. Nothing else leaves your device.

## Wi-Fi sync

1. On the computer, open Settings → Devices & Sync and turn on *Phone sync*. A QR code appears.
2. On the phone, open the same screen and tap *Scan QR code*. Allow the camera the first time. In a browser you can paste the code's text instead.
3. The phone then syncs whenever the app opens or comes back to the foreground (at most once a minute), every 5 minutes while it's open, shortly after you change something, and on demand. If the computer's address changed (a new IP from the router), the phone finds it again on the same Wi-Fi.

- **What syncs:** entries, progress history, custom covers and deletions, both ways. When the same entry changed on both sides, the most recent change wins. Syncs are refused while the two devices' clocks are more than 5 minutes apart.
- **Privacy:** data stays inside your network (port 47821). The pairing code is never sent: both devices turn it into a key, and every message is encrypted with it (AES-256-GCM), so others on the same Wi-Fi can neither read your library nor take over the pairing. *Make a new pairing code* revokes every earlier pairing.
- **Covers** are sent only to a device that doesn't have them yet, so everyday syncs stay small.
- **Each device has its own space for covers.** The computer keeps every custom cover. A phone keeps as many as fit in its free space (or up to a size you pick in Settings → Storage → Space for covers), the covers of your newest and most recently viewed entries first. Any other cover loads from the computer when it's shown, so a small phone can still sync a large library. Covers made on a phone stay on it until the computer has them.
- **Google Drive (optional):** connect Drive on the computer (Settings → Google Drive) and it keeps an encrypted copy of every custom cover in a hidden Ayame folder of your own Drive. Phones that synced with the computer can connect too, and then load covers from Drive when the computer can't be reached (on Wi-Fi, or on mobile data if you allow it). Ayame can only see its own hidden folder, never your other files. Builds need the OAuth client IDs in `.env.local` (`VITE_GOOGLE_DESKTOP_CLIENT_ID`, `VITE_GOOGLE_DESKTOP_CLIENT_SECRET`, `VITE_GOOGLE_ANDROID_CLIENT_ID`); the Android client is tied to the signing key's SHA-1.
- Both devices need this version of Ayame (sync protocol 2); an older one is told to update. A browser can sync only from a secure page (the app, `localhost` or HTTPS), since encryption needs WebCrypto.
- Windows asks once whether Ayame may use private networks. Allow it, or phones can't reach the computer.

## Getting started

Needs Node.js 20.19 or newer (Vite 8).

```bash
git clone https://github.com/Misaka545/ayame
cd ayame
npm install
npm run dev
```

No environment variables or accounts are needed.

| Command | What it does |
| --- | --- |
| `npm run dev` | Web app with hot reload |
| `npm run build` / `npm run preview` | Production build of the web app, and a local preview of it |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest) |
| `npm run desktop:dev` | Desktop window with live reload |
| `npm run desktop:build` | `desktop/build/bin/Ayame.exe` |
| `npm run android:sync` | Build the web app and copy it into the Android project |
| `npm run android:build` | Debug APK at `android/app/build/outputs/apk/debug/app-debug.apk` |
| `npm run android:release` | Signed release APK (see [docs/releasing.md](docs/releasing.md)) |
| `npm run android:open` | Open the Android project in Android Studio |
| `npm run screens` | Screenshots of the main screens on an emulator, compared with `screenshots/baseline` |

### Windows app

Needs Go 1.23+ and the Wails CLI v2:

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1
npm run desktop:build
```

The window uses the system WebView2. The desktop library is stored in `%APPDATA%\Ayame`. The sync server's tests run with `go test ./...` inside `desktop/`.

### Android app

Needs the Android SDK. Android Studio's bundled JDK works as `JAVA_HOME`.

```bash
npm run android:build
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The app talks to the computer with native HTTP, so plain HTTP inside the home network works. QR codes are read with ML Kit (`@capacitor-mlkit/barcode-scanning`) and drawn with Ayame's own scanner screen, which needs the camera permission. The barcode model comes from Google Play services rather than the APK (`android/build.gradle`), so on a phone without Play services paste the pairing code instead. Release builds are shrunk with R8 (about 2.5 MB).

Releases (version numbers, signing, the CI that builds them, and publishing the Google sign-in) are described in [docs/releasing.md](docs/releasing.md). The privacy policy is [docs/privacy.md](docs/privacy.md).

## Tech stack

- React 19 + Vite 8, IndexedDB (no backend)
- Wails v2 (Go) for the Windows app and its LAN sync server
- Capacitor 8 for the Android app, with ML Kit barcode scanning
- framer-motion, Lenis, Blossom Carousel, Tailwind CSS utilities and plain CSS
- AniList GraphQL API for search and import, Open Library for books

## Project structure

```
src/
  App.jsx                 Tabs, modals and toasts
  main.jsx                Entry point and service-worker registration
  index.css / App.css     Design tokens (light and dark) and app styles
  hooks/
    useItems.js           Library data, writes, undo and history logging
    useSync.js            Sync wiring: serve phones on desktop, auto-sync on phones
    useHistory.js         Progress-history readers
    useToasts.js          Toast queue (used for Undo)
    useConfirm.js         Shared confirm/alert dialog state
    useTheme.js           Light/dark theme
    useLayout.js          Breakpoints and the collapsible sidebar
  lib/
    db.js                 IndexedDB storage (items, history, covers as Blobs by hash)
    coverLimit.js         How much space covers may use on this device
    coverCache.js         Loading covers a phone doesn't hold (computer, then Drive)
    coverArchive.js       Encrypted cover copies in Google Drive
    drive.js, googleAuth.js  Drive API calls and Google sign-in
    coverData.js          Cover Blob <-> data: URL conversion and hashing
    items.js              Entry validation, timestamps, filtering, sorting
    history.js            History merging, streaks, relative times
    stats.js              Derived statistics for the Stats tab
    tags.js               Tag normalisation and tag counts
    anilist.js            AniList search and import queries
    openLibrary.js        Open Library book search
    importers.js          MyAnimeList/AniList parsing and merge planning
    sync.js               Device identity, merge-based sync protocol, pairing codes
    syncCrypto.js         Sync encryption (key from the pairing code; matches desktop/synccrypto.go)
    sha256.js             Content hashes for covers
    platform.js           Desktop bridge, native HTTP, camera and QR scanning
    smoothScroll.js       Lenis setup and scroll locking
  views/                  Home (Dashboard), Library, Stats and Settings
  components/
    FocusRail.jsx         Home carousel on desktop
    MobileDiscover.jsx    Home carousel on phones (endless, autoplay)
    QrScanner.jsx         In-app camera view for the pairing code
    SyncPanel.jsx         Devices & Sync settings
    ...                   Cards, forms, filters, toasts, navigation, icons
  utils/coverImage.js   Checks a chosen cover image (kept full size)
desktop/                  Wails app: window, LAN sync server and its tests (Go)
android/                  Capacitor Android project
public/                   Service worker, PWA manifest and icons
```

## License

MIT. See [LICENSE](LICENSE).
