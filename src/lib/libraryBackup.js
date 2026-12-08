// Encrypted backups of the whole library (entries and progress history) in
// the same hidden Drive folder as the covers (coverArchive.js), so the
// library survives losing every device.
//
// - The computer, which every phone syncs with, writes one snapshot a day
//   (today's file is replaced as the library changes) and keeps the last
//   KEEP_DAYS days.
// - Any device connected to Drive can restore one. Custom covers aren't in the
//   snapshot; entries point to them and they load from the cover archive.
// - Snapshots are encrypted with a key derived from the archive key. On a new
//   device with no key yet, the recovery key (the archive key, shown in
//   Settings on the computer) unlocks them.
// File: 0x01 | iv (12 bytes) | AES-GCM( gzip( backup JSON ) ).
import { getArchiveKey } from './archiveKey';
import { buildBackup, parseBackup } from './backup';
import { getAllHistory, getAllItems, getMeta, notifyScope, setMeta, subscribe } from './db';
import { deleteFile, downloadFile, listFiles, updateFile, uploadFile } from './drive';
import { getGoogleAccount } from './googleAuth';
import { isDesktopApp } from './platform';

const FORMAT = 1;
const KEEP_DAYS = 14;
const SETTINGS_KEY = 'libraryBackup'; // { on, lastAt, error }
const NAME = /^library-(\d{4}-\d{2}-\d{2})\.ayl$/;
const MULTIPART_MAX = 5 * 1024 * 1024;

const fileNameFor = (date) => `library-${date}.ayl`;
const today = () => new Date().toISOString().slice(0, 10);

// ---- crypto ----

async function libraryKey(rawKey) {
  const raw = rawKey || (await getArchiveKey());
  if (!raw) return null;
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const master = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('ayame-archive'), info: new TextEncoder().encode('library v1') },
    master,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

export async function sealLibrary(key, backup) {
  const plain = await pipe(new TextEncoder().encode(JSON.stringify(backup)), new CompressionStream('gzip'));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(13 + sealed.length);
  out[0] = FORMAT;
  out.set(iv, 1);
  out.set(sealed, 13);
  return out;
}

export async function openLibrary(key, bytes) {
  if (bytes[0] !== FORMAT) throw new Error('This backup was made by a newer version of Ayame.');
  let plain;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 13) }, key, bytes.subarray(13)));
  } catch {
    throw new Error('This recovery key doesn’t open the backup.');
  }
  return JSON.parse(new TextDecoder().decode(await pipe(plain, new DecompressionStream('gzip'))));
}

// ---- settings ----

export async function getLibraryBackupSettings() {
  return { on: false, lastAt: null, error: null, ...((await getMeta(SETTINGS_KEY)) || {}) };
}

async function saveSettings(patch) {
  await setMeta(SETTINGS_KEY, { ...(await getLibraryBackupSettings()), ...patch });
  notifyScope('archive');
}

/** Turn the daily library backup on or off (the computer). */
export async function setLibraryBackup(on) {
  await saveSettings({ on: !!on, error: null });
  if (on) scheduleLibraryBackup(0);
}

// ---- backing up ----

async function snapshots() {
  const files = await listFiles();
  return [...files.entries()]
    .map(([name, f]) => ({ name, id: f.id, size: f.size, date: NAME.exec(name)?.[1] }))
    .filter((f) => f.date)
    .sort((a, b) => b.date.localeCompare(a.date));
}

let running = false;

/** Write today's snapshot now and drop ones older than KEEP_DAYS. */
export async function backUpLibrary() {
  if (running || !isDesktopApp()) return;
  const [settings, account, key] = await Promise.all([getLibraryBackupSettings(), getGoogleAccount(), libraryKey()]);
  if (!settings.on || !account || !key) return;
  running = true;
  try {
    const [items, history] = await Promise.all([getAllItems(), getAllHistory()]);
    const bytes = await sealLibrary(key, buildBackup(items, history));
    const existing = await snapshots();
    const current = existing.find((f) => f.date === today());
    if (current && bytes.byteLength <= MULTIPART_MAX) {
      await updateFile(current.id, bytes);
    } else {
      await uploadFile(fileNameFor(today()), bytes);
      if (current) await deleteFile(current.id);
    }
    const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
    for (const old of existing.filter((f) => f.date < cutoff)) await deleteFile(old.id);
    await saveSettings({ lastAt: new Date().toISOString(), error: null });
  } catch (err) {
    console.error('Library backup failed:', err);
    await saveSettings({ error: err?.message || 'Library backup to Google Drive failed.' });
  } finally {
    running = false;
  }
}

let timer = null;

export function scheduleLibraryBackup(delayMs = 2 * 60_000) {
  clearTimeout(timer);
  timer = setTimeout(() => backUpLibrary(), delayMs);
}

/** On the computer: back up a while after the library changes. */
export function startLibraryBackupWatcher() {
  if (!isDesktopApp()) return () => {};
  scheduleLibraryBackup(30_000);
  return subscribe((scope) => {
    if (scope === 'items' || scope === 'history') scheduleLibraryBackup();
  });
}

// ---- restoring ----

/** Snapshots in Drive, newest first: [{ date, id, size }]. */
export async function listLibraryBackups() {
  return (await snapshots()).map(({ date, id, size }) => ({ date, id, size }));
}

const isRecoveryKey = (v) => /^[A-Za-z0-9+/]{43}=$/.test(v);

/**
 * Read snapshot `id`, with this device's key or a recovery key typed in.
 * Returns the parsed backup ({ items, history, covers, skipped }).
 */
export async function readLibraryBackup(id, { recoveryKey } = {}) {
  const typed = (recoveryKey || '').replace(/\s+/g, '');
  if (typed && !isRecoveryKey(typed)) throw new Error('That isn’t a recovery key. It is 44 characters long and ends with “=”.');
  const key = await libraryKey(typed || undefined);
  if (!key) throw new Error('Enter the recovery key from Settings → Google Drive on your computer.');
  return parseBackup(await openLibrary(key, await downloadFile(id)));
}
