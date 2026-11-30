# Ayame - Personal Collection Tracker

A personal anime, manga, movie and book tracker built with React. Everything runs and is stored locally on your device: no account, no server, no cloud database.

## Features

- Works fully offline; data is stored in the browser's IndexedDB on this device
- Install as an app (PWA) from the browser menu → *Install Ayame*
- Add entries manually or search AniList to fill in title, alias, type, total and cover
- Track progress, status, rating and notes; entries auto-complete when progress reaches the total
- Progress history per entry and a daily streak (shown on the Stats tab)
- Undo for deletes and progress changes (toast with an Undo button)
- Stats tab: totals, 26-week activity heatmap, completions per month, status/type/rating/tag breakdowns
- Tags (AniList genres added automatically) with suggestions from your existing tags
- Library with search, combinable filters (status + type + tags), sorting and smooth (Lenis) scrolling
- Dashboard carousel with random picks from your collection
- Export/import the whole library as a JSON backup file
- Import your list from MyAnimeList (XML export, .xml or .xml.gz) or AniList (public lists by username), with a preview and duplicate handling
- Dark and light theme
- Windows desktop app (Wails, ~13 MB) that phones on the same Wi-Fi can sync with — no cloud, no account

## Your data

Your library is only saved on the device and browser you use it in.

- **Back up regularly:** Settings → Backup → *Export* downloads a JSON file. Use *Restore from backup* to restore it or to move your library to another device.
- **Protect it from cleanup:** Settings → Storage → *Protect* asks the browser not to clear the data when disk space is low. Installed apps usually get this automatically.
- **Moving from the old cloud version:** open the old (Firebase) version, export your data from Profile, then import that file here.

Only the AniList features use the internet: search sends the title you type, the AniList import sends the username, and the MyAnimeList import (optionally) sends the list's MyAnimeList ids to look up covers. Nothing else leaves your device.

## Desktop & Android apps, Wi-Fi sync

The `desktop/` folder wraps the web app in a native Windows window with [Wails](https://wails.io) (Go + the system WebView2), and adds a small sync server for the local network.

- **Pair a device:** on the computer open Settings → Devices & Sync and turn on *Phone sync*. In the Android app tap *Scan QR code* (or paste the code's text, which also works in a browser).
- **What syncs:** entries, progress history and deletions, both ways. When the same entry was changed on both devices, the most recent change wins.
- **Privacy:** data only travels inside your network, over plain HTTP, and is accepted only with the pairing token. *Make a new pairing code* revokes old pairings. Windows asks once whether Ayame may use private networks — allow it.

Build it (needs Go 1.23+ and the Wails CLI v2):

```bash
go install github.com/wailsapp/wails/v2/cmd/wails@v2.17.1
npm run desktop:dev     # live-reloading desktop window
npm run desktop:build   # desktop/build/bin/Ayame.exe
```

The desktop library lives in `%APPDATA%\Ayame`.

The `android/` folder is a [Capacitor](https://capacitorjs.com) project around the same web app. It talks to the computer with native HTTP (so plain HTTP inside the home network works) and scans the pairing QR code with Google's code scanner, which needs no camera permission.

Build it (needs the Android SDK; Android Studio's bundled JDK works as `JAVA_HOME`):

```bash
npm run android:build   # android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open    # open the project in Android Studio
```

## Tech Stack

- React 19 + Vite 8
- Wails v2 (Go) for the Windows app and its LAN sync server
- Capacitor 8 for the Android app
- IndexedDB (no backend)
- framer-motion, Lenis, Tailwind CSS (utility classes) + vanilla CSS
- AniList GraphQL API for search

## Setup

```bash
git clone https://github.com/Misaka545/anitodolist
cd anitodolist
npm install
npm run dev
```

No environment variables or accounts are needed.

## Build

```bash
npm run build
npm run preview
```

## Project Structure

```
src/
  App.jsx                 Composes the app: tabs, modals, toasts
  main.jsx                Entry point and PWA service-worker registration
  index.css / App.css     Design tokens and app styles
  hooks/
    useItems.js           Library data, writes, undo and history logging
    useHistory.js         Progress-history readers
    useToasts.js          Toast queue (used for Undo)
    useConfirm.js         Shared confirm/alert dialog state
    useTheme.js           Light/dark theme
    useLayout.js          Breakpoints and the collapsible sidebar
  lib/
    db.js                 IndexedDB storage (items + history)
    items.js              Entry validation, timestamps, filtering, sorting
    history.js            History merging, streaks, relative times
    stats.js              Derived statistics for the Stats tab
    tags.js               Tag normalisation and library tag counts
    anilist.js            AniList search and import queries
    importers.js          MyAnimeList/AniList parsing and merge planning
    smoothScroll.js       Lenis setup and scroll locking
    sync.js               Device identity, merge-based sync protocol, pairing codes
    platform.js           Desktop bridge and HTTP transport for syncing
  views/                  Dashboard, Library, Stats and Settings tabs
  components/             Cards, forms, carousel, toasts, navigation, icons
  utils/imageCompressor.js  Client-side cover compression
desktop/                  Wails app: window, LAN sync server (Go), icons
public/
  sw.js                   Service worker (offline app shell)
  manifest.webmanifest    PWA manifest
```

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
