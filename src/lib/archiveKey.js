// The key that encrypts covers in the Google Drive archive.
//
// The computer makes it when Drive is first connected there, and gives it to
// phones over the (already encrypted) LAN sync. Google only ever sees
// encrypted files with meaningless names. Kept in this device's meta store.
import { getMeta, setMeta } from './db';

const KEY = 'archiveKey';
const isKey = (v) => typeof v === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(v); // 32 bytes, base64

export async function getArchiveKey() {
  const k = await getMeta(KEY);
  return isKey(k) ? k : null;
}

/** The computer's key, making one the first time. */
export async function ensureArchiveKey() {
  const existing = await getArchiveKey();
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const key = btoa(String.fromCharCode(...bytes));
  await setMeta(KEY, key);
  return key;
}

/** Take the key the computer sent during a sync. */
export async function receiveArchiveKey(key) {
  if (!isKey(key) || key === (await getArchiveKey())) return false;
  await setMeta(KEY, key);
  return true;
}
