// Tells the Windows and Android apps when a newer Ayame is out, from the
// repository's latest GitHub release (drafts and pre-releases don't count).
// At most once a day; nothing is sent but an anonymous request to GitHub's
// public API. The web app updates itself, so it never checks.

import { version as currentVersion } from '../../package.json';
import { getMeta, setMeta } from './db';
import { isDesktopApp, isNativeApp } from './platform';

const LATEST_URL = 'https://api.github.com/repos/Misaka545/ayame/releases/latest';
const META_KEY = 'updateCheck'; // { checkedAt, latest: { version, url } | null, notified }
const DAY_MS = 24 * 60 * 60 * 1000;
// GitHub allows 60 anonymous requests an hour per address, which a shared
// one (VPN, mobile carrier) can use up: then try again a few hours later.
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
  const response = await fetch(LATEST_URL, { headers: { Accept: 'application/vnd.github+json' }, signal });
  if (response.status === 404) {
    // no published release yet
    const next = { ...state, checkedAt: Date.now(), latest: null };
    await setMeta(META_KEY, next);
    return next;
  }
  if ((response.status === 403 || response.status === 429) && response.headers.get('x-ratelimit-remaining') === '0') {
    await setMeta(META_KEY, { ...state, checkedAt: Date.now() - DAY_MS + BUSY_RETRY_MS });
    const err = new Error('GitHub is busy right now. Try again later.');
    err.busy = true;
    throw err;
  }
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const release = await response.json();
  const next = {
    ...state,
    checkedAt: Date.now(),
    latest: parseVersion(release.tag_name)
      ? { version: release.tag_name.replace(/^v/, ''), url: release.html_url }
      : null,
  };
  await setMeta(META_KEY, next);
  return next;
}

/** Remember that the user was told about this version, so it's said once. */
export async function markUpdateNotified(version) {
  await setMeta(META_KEY, { ...(await getUpdateState()), notified: version });
}

export { currentVersion };
