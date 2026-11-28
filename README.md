# Ayame - Personal Collection Tracker

A personal anime, manga, movie and book tracker built with React. Everything runs and is stored locally on your device: no account, no server, no cloud database.

## Features

- Works fully offline; data is stored in the browser's IndexedDB on this device
- Install as an app (PWA) from the browser menu → *Install Ayame*
- Add entries manually or search AniList to fill in title, alias, type, total and cover
- Track progress, status, rating and notes; entries auto-complete when progress reaches the total
- Progress history per entry, a daily streak, and a "Continue" row on the dashboard
- Undo for deletes and progress changes (toast with an Undo button)
- Stats tab: totals, 26-week activity heatmap, completions per month, status/type/rating/tag breakdowns
- Tags (AniList genres added automatically) with suggestions from your existing tags
- Library with search, combinable filters (status + type + tags), sorting and smooth (Lenis) scrolling
- Dashboard carousel with random picks from your collection
- Export/import the whole library as a JSON backup file
- Import your list from MyAnimeList (XML export, .xml or .xml.gz) or AniList (public lists by username), with a preview and duplicate handling
- Dark and light theme

## Your data

Your library is only saved on the device and browser you use it in.

- **Back up regularly:** Profile → *Export Data* downloads a JSON file. Use *Import Data* to restore it or to move your library to another device.
- **Protect it from cleanup:** Profile → *Protect* asks the browser not to clear the data when disk space is low. Installed apps usually get this automatically.
- **Moving from the old cloud version:** open the old (Firebase) version, export your data from Profile, then import that file here.

Only the AniList features use the internet: search sends the title you type, the AniList import sends the username, and the MyAnimeList import (optionally) sends the list's MyAnimeList ids to look up covers. Nothing else leaves your device.

## Tech Stack

- React 19 + Vite 8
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
    useLayout.js          Mobile breakpoint and sidebar swipe
  lib/
    db.js                 IndexedDB storage (items + history)
    items.js              Entry validation, timestamps, filtering, sorting
    history.js            History merging, streaks, relative times
    stats.js              Derived statistics for the Stats tab
    tags.js               Tag normalisation and library tag counts
    anilist.js            AniList search and import queries
    importers.js          MyAnimeList/AniList parsing and merge planning
    smoothScroll.js       Lenis setup and scroll locking
  views/                  Dashboard, Library, Stats and Profile tabs
  components/             Cards, forms, carousel, toasts, navigation, icons
  utils/imageCompressor.js  Client-side cover compression
public/
  sw.js                   Service worker (offline app shell)
  manifest.webmanifest    PWA manifest
```

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.
