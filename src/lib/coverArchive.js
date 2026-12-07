// A copy of every custom cover in the user's own Google Drive (appDataFolder),
// so a phone can load covers it doesn't hold even away from home.
//
// - The computer uploads every cover it has, and downloads any it is missing
//   that a phone put there first.
// - A phone uploads the covers made on it (until the computer has them they
//   may be the only copy), and downloads covers it needs when the computer
//   can't be reached (coverCache.js). On mobile data only if allowed.
// Each file is encrypted with AES-GCM under the archive key, and named by an
// HMAC of the cover's hash, so Google can't tell which images they are.
// File: 0x01 | iv (12 bytes) | AES-GCM( mimeLength (1 byte) | mime | image ).
import { getArchiveKey } from './archiveKey';
import { coverFromDataUrl, dataUrlFromBlob } from './coverData';
import {
  getCoverBlob, getCoverUsage, getMeta, missingCoverRefs, notifyScope, putCovers, setMeta, subscribe,
} from './db';
import { downloadFile, getDriveInfo, listFiles, uploadFile } from './drive';
import {
  getGoogleAccount, googleSignInAvailable, saveGoogleAccount, SignedOutError, signInToGoogle, signOutOfGoogle,
} from './googleAuth';
import { isCoverHash } from './sha256';
import { isDesktopApp } from './platform';

const SETTINGS_KEY = 'archiveSettings'; // { mobileData: boolean, backedUp, lastRunAt, error }
const FORMAT = 1;

// ---- crypto ----

let keys = null; // { raw, enc: CryptoKey, names: CryptoKey }

async function archiveKeys() {
  const raw = await getArchiveKey();
  if (!raw) return null;
  if (keys?.raw === raw) return keys;
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const master = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  const derive = (info, algorithm, usages) =>
    crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('ayame-archive'), info: new TextEncoder().encode(info) },
      master,
      algorithm,
      false,
      usages
    );
  const [enc, names] = await Promise.all([
    derive('covers v1', { name: 'AES-GCM', length: 256 }, ['encrypt', 'decrypt']),
    derive('names v1', { name: 'HMAC', hash: 'SHA-256', length: 256 }, ['sign']),
  ]);
  keys = { raw, enc, names };
  return keys;
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function fileName(k, hash) {
  return `${hex(await crypto.subtle.sign('HMAC', k.names, new TextEncoder().encode(hash))).slice(0, 40)}.ayc`;
}

async function seal(k, blob) {
  const mime = new TextEncoder().encode(blob.type || 'application/octet-stream');
  const image = new Uint8Array(await blob.arrayBuffer());
  const plain = new Uint8Array(1 + mime.length + image.length);
  plain[0] = mime.length;
  plain.set(mime, 1);
  plain.set(image, 1 + mime.length);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.enc, plain));
  const out = new Uint8Array(1 + 12 + sealed.length);
  out[0] = FORMAT;
  out.set(iv, 1);
  out.set(sealed, 13);
  return out;
}

async function open(k, bytes) {
  if (bytes[0] !== FORMAT) throw new Error('Unknown archive file format.');
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 13) }, k.enc, bytes.subarray(13)));
  const mimeLength = plain[0];
  const mime = new TextDecoder().decode(plain.subarray(1, 1 + mimeLength));
  return new Blob([plain.subarray(1 + mimeLength)], { type: mime });
}

// ---- status ----

let running = null; // { done, total } while a backup runs
let lastError = null;

export async function getArchiveSettings() {
  return { mobileData: false, ...((await getMeta(SETTINGS_KEY)) || {}) };
}

async function saveArchiveSettings(patch) {
  await setMeta(SETTINGS_KEY, { ...(await getArchiveSettings()), ...patch });
}

const changed = () => notifyScope('archive');

/** Allow loading covers from Drive over mobile data (phones). */
export async function setArchiveMobileData(on) {
  await saveArchiveSettings({ mobileData: !!on });
  changed();
}

// navigator.connection is there in Android's WebView; elsewhere assume Wi-Fi.
const onMobileData = () => navigator.connection?.type === 'cellular';

/**
 * Everything the Settings section shows:
 * { available, hub, hasKey, connected, email, usage, limit, backedUp, total,
 *   running: { done, total } | null, error, mobileData, lastRunAt }
 */
export async function getArchiveStatus({ withDrive = false } = {}) {
  const hub = isDesktopApp();
  const [account, settings, hasKey] = await Promise.all([getGoogleAccount(), getArchiveSettings(), getArchiveKey()]);
  const status = {
    available: googleSignInAvailable(),
    hub,
    hasKey: !!hasKey,
    connected: !!account,
    email: account?.email || '',
    backedUp: settings.backedUp ?? null,
    total: settings.total ?? null,
    lastRunAt: settings.lastRunAt || null,
    mobileData: settings.mobileData,
    running,
    error: lastError,
    usage: null,
    limit: null,
  };
  if (withDrive && account) {
    try {
      const info = await getDriveInfo();
      Object.assign(status, { usage: info.usage, limit: info.limit, email: info.email || status.email });
      if (info.email && info.email !== account.email) await saveGoogleAccount({ email: info.email });
    } catch (err) {
      if (err instanceof SignedOutError) status.connected = false;
    }
  }
  return status;
}

// ---- connect / disconnect ----

/** Sign in and start the first backup. The computer makes the archive key. */
export async function connectArchive({ ensureKey } = {}) {
  if (ensureKey) await ensureKey();
  if (!(await getArchiveKey())) {
    throw new Error('Connect Google Drive on your computer first, then sync this phone.');
  }
  await signInToGoogle();
  lastError = null;
  try {
    const info = await getDriveInfo();
    await saveGoogleAccount({ email: info.email });
  } catch {
    // shown as connected without an address
  }
  changed();
  scheduleBackup(0);
}

/** Stop using Drive on this device. Files already there stay in Drive. */
export async function disconnectArchive() {
  await signOutOfGoogle();
  await saveArchiveSettings({ backedUp: null, total: null, lastRunAt: null });
  lastError = null;
  changed();
}

// ---- backup (upload) ----

let listing = null; // { at, files } cached Drive listing
const LISTING_TTL_MS = 10 * 60_000;

async function driveFiles(fresh = false) {
  if (!fresh && listing && Date.now() - listing.at < LISTING_TTL_MS) return listing.files;
  listing = { at: Date.now(), files: await listFiles() };
  return listing.files;
}

async function ready() {
  const [account, k] = await Promise.all([getGoogleAccount(), archiveKeys()]);
  return account && k ? k : null;
}

/**
 * Upload covers Drive doesn't have yet: all of them from the computer, the
 * ones made here from a phone. The computer also downloads covers it lacks
 * that a phone uploaded. Runs one at a time; returns when done.
 */
export async function backUpCovers() {
  if (running) return;
  const k = await ready();
  if (!k) return;
  const hub = isDesktopApp();
  if (!hub && onMobileData() && !(await getArchiveSettings()).mobileData) return;
  running = { done: 0, total: 0 };
  lastError = null;
  changed();
  try {
    const usage = await getCoverUsage();
    const mine = hub ? usage.hashes : usage.pending;
    // A phone only uploads covers made on it; most of the time there are none.
    if (!hub && !mine.length) return;
    const files = await driveFiles(true);
    const named = await Promise.all(mine.map(async (hash) => ({ hash, name: await fileName(k, hash) })));
    const todo = named.filter((c) => !files.has(c.name));
    running = { done: 0, total: todo.length };
    changed();
    for (const { hash, name } of todo) {
      const blob = await getCoverBlob(hash);
      if (blob) {
        await uploadFile(name, await seal(k, blob));
        files.set(name, { id: null, size: blob.size });
      }
      running = { done: running.done + 1, total: todo.length };
      changed();
    }
    if (hub) {
      // Covers a phone uploaded before the computer got them.
      notInArchive.clear();
      const missing = await missingCoverRefs();
      const found = await fetchFromArchive(missing, { files: await driveFiles(true) });
      if (found.length) await putCovers(found);
    }
    const all = hub ? (await getCoverUsage()).hashes : usage.hashes;
    let backedUp = 0;
    for (const hash of all) if (files.has(await fileName(k, hash))) backedUp += 1;
    await saveArchiveSettings({ backedUp, total: all.length, lastRunAt: new Date().toISOString() });
  } catch (err) {
    console.error('Drive backup failed:', err);
    lastError = err instanceof SignedOutError ? err.message : err?.message || 'Backup to Google Drive failed.';
  } finally {
    running = null;
    changed();
  }
}

let backupTimer = null;

/** Run a backup soon (bursts of changes run once). */
export function scheduleBackup(delayMs = 20_000) {
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => backUpCovers(), delayMs);
}

/**
 * Back up whenever covers change: on the computer after phones sync, on a
 * phone when a cover is chosen there (which arrives as an entry change).
 */
export function startArchiveWatcher() {
  getGoogleAccount().then((a) => a && scheduleBackup(5_000));
  return subscribe((scope) => {
    if (scope === 'covers' || scope === 'items') getGoogleAccount().then((a) => a && scheduleBackup());
  });
}

// ---- download ----

const notInArchive = new Set();

/**
 * Covers for these hashes from Drive, as { hash, data } (checked again by
 * putCovers). Skips ones Drive doesn't have. Empty when Drive isn't
 * connected, or on mobile data unless that's allowed.
 */
export async function fetchFromArchive(hashes, { files } = {}) {
  const wanted = (hashes || []).filter((h) => isCoverHash(h) && !notInArchive.has(h));
  if (!wanted.length) return [];
  const k = await ready();
  if (!k) return [];
  if (!isDesktopApp() && onMobileData() && !(await getArchiveSettings()).mobileData) return [];
  const list = files || (await driveFiles());
  const out = [];
  for (const hash of wanted) {
    const file = list.get(await fileName(k, hash));
    if (!file?.id) {
      notInArchive.add(hash);
      continue;
    }
    try {
      const blob = await open(k, await downloadFile(file.id));
      const data = await dataUrlFromBlob(blob);
      if (coverFromDataUrl(data)?.hash === hash) out.push({ hash, data });
    } catch (err) {
      console.warn('Could not load a cover from Drive:', err);
    }
  }
  return out;
}

/** Look in Drive again for covers it didn't have (after a backup elsewhere). */
export function forgetArchiveMisses() {
  notInArchive.clear();
  listing = null;
}
