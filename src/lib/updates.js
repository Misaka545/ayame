// Tells the Windows and Android apps when a newer Ayame is out, from the
// repository's latest GitHub release (drafts and pre-releases don't count).
// At most once a day; nothing is sent but an anonymous request to GitHub.
// The web app updates itself, so it never checks.
//
// github.com redirects …/releases/latest to the newest release's page, and
// that address names its version. The website, unlike GitHub's API, isn't
// limited to 60 requests an hour per address (a VPN or a carrier's shared
// one used it up). It doesn't allow a WebView's fetch (CORS), so the request
// is made natively: by the Go side on Windows, CapacitorHttp on Android.

import { version as currentVersion } from '../../package.json';
import { getMeta, setMeta } from './db';
import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import { isDesktopApp, isNativeApp } from './platform';

const LATEST_URL = 'https://github.com/Misaka545/ayame/releases/latest';
const META_KEY = 'updateCheck'; // { checkedAt, latest: { version, url } | null, notified }
const DAY_MS = 24 * 60 * 60 * 1000;
// When GitHub asks to slow down, try again a few hours later.
const BUSY_RETRY_MS = 3 * 60 * 60 * 1000;

export const updatesAvailable = () => isNativeApp() || isDesktopApp();

/** "v1.2.3" / "1.2.3-beta" → [1, 2, 3], or null when it isn't a version. */
export function parseVersion(text) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(text || '').trim());
  return match ? match.slice(1, 4).map(Number) : null;
}

/** Whether version `a` is newer than version `b`. */
export function isNewer(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

export async function getUpdateState() {
  return (await getMeta(META_KEY)) || { checkedAt: null, latest: null, notified: null };
}

/** The newer release, if the last check found one: { version, url } or null. */
export function newerRelease(state) {
  return state?.latest && isNewer(state.latest.version, currentVersion) ? state.latest : null;
}

/**
 * Ask GitHub for the latest release (once a day unless `force`). Returns the
 * stored state, or null when it was checked recently and nothing was asked.
 */
export async function checkForUpdate({ force = false, signal } = {}) {
  if (!updatesAvailable()) return null;
  const state = await getUpdateState();
  if (!force && state.checkedAt && Date.now() - state.checkedAt < DAY_MS) return null;
  let address;
  try {
    address = await latestReleaseAddress();
  } catch (err) {
    if (err.busy) await setMeta(META_KEY, { ...state, checkedAt: Date.now() - DAY_MS + BUSY_RETRY_MS });
    throw err;
  }
  if (signal?.aborted) return null;
  const next = { ...state, checkedAt: Date.now(), latest: releaseFromAddress(address) };
  await setMeta(META_KEY, next);
  return next;
}

/**
 * Version and page of the release a …/releases/tag/<tag> address points to,
 * or null (no release yet: GitHub then sends to …/releases).
 */
export function releaseFromAddress(address) {
  const tag = /\/releases\/tag\/([^/?#]+)/.exec(address || '')?.[1];
  if (!tag) return null;
  const name = decodeURIComponent(tag);
  return parseVersion(name) ? { version: name.replace(/^v/, ''), url: address } : null;
}

function busyError() {
  const err = new Error('GitHub is busy right now. Try again later.');
  err.busy = true;
  return err;
}

// Where github.com sends …/releases/latest; only that first answer is read.
async function latestReleaseAddress() {
  if (isDesktopApp()) {
    try {
      return await window.go.main.App.LatestRelease();
    } catch (err) {
      throw String(err?.message ?? err) === 'github-busy' ? busyError() : err;
    }
  }
  const res = await CapacitorHttp.request({
    url: LATEST_URL,
    method: 'HEAD',
    disableRedirects: true,
    connectTimeout: 20_000,
    readTimeout: 20_000,
  });
  if (res.status === 429) throw busyError();
  const header = Object.entries(res.headers || {}).find(([k]) => k.toLowerCase() === 'location')?.[1];
  if (header) return new URL(header, LATEST_URL).href;
  // Followed the redirect after all: the final address says the same.
  if (res.status >= 200 && res.status < 300 && res.url && res.url !== LATEST_URL) return res.url;
  if (res.status === 404) return null;
  throw new Error(`GitHub answered ${res.status}`);
}

const AppUpdate = registerPlugin('AppUpdate');

/**
 * Download a release, check it against its published SHA-256, and install
 * it: on Windows the installer runs silently and Ayame opens again; on
 * Android, Android's installer opens to confirm. `onProgress(percent)` while
 * downloading. Rejects with `needsPermission` when Android first has to be
 * told that Ayame may install apps (its settings page opens).
 */
export async function installUpdate(version, onProgress = () => {}) {
  if (isDesktopApp()) {
    const off = window.runtime?.EventsOn?.('update:progress', onProgress);
    try {
      await window.go.main.App.InstallUpdate(version);
    } catch (err) {
      throw new Error(String(err?.message ?? err));
    } finally {
      off?.();
    }
    return;
  }
  const listener = await AppUpdate.addListener('progress', ({ percent }) => onProgress(percent));
  try {
    await AppUpdate.install({ version });
  } catch (err) {
    if (err?.code === 'needs-permission') err.needsPermission = true;
    throw err;
  } finally {
    listener.remove();
  }
}

/** Remember that the user was told about this version, so it's said once. */
export async function markUpdateNotified(version) {
  await setMeta(META_KEY, { ...(await getUpdateState()), notified: version });
}

export { currentVersion };
