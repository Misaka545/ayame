// Backup files: a snapshot of the library and its progress history.
//
// v2 (current): { app: 'ayame', version: 2, exportedAt, items: [...], history: [...],
//                 covers: [{ hash, data }] }   custom covers, full size, as data: URLs
// v1 (older):   a bare array of entries, with no history. Still accepted.
// (Early v2 files have no `covers` and keep custom covers inline in coverUrl.)
import { sanitizeImportedItem } from './items';
import { BOOK_UNITS } from './mediaTypes';

export const BACKUP_VERSION = 2;

// Device-local sync bookkeeping never goes into a backup.
const snapshot = ({ changedAt: _c, receivedFrom: _f, deletedAt: _d, ...rest }) => rest;

export function buildBackup(items, history, covers = [], now = new Date()) {
  return {
    app: 'ayame',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    items: items.filter((i) => !i.deletedAt).map(snapshot),
    history: history.filter((h) => !h.deletedAt).map(snapshot),
    covers,
  };
}

/**
 * The backup as a JSON file. Covers are written piece by piece: one string
 * holding every full-size cover could pass the browser's string size limit.
 */
export function backupBlob({ covers = [], ...rest }) {
  const head = JSON.stringify(rest);
  const parts = [head.slice(0, -1), ',"covers":['];
  covers.forEach((c, i) => parts.push(i ? ',' : '', JSON.stringify({ hash: c.hash, data: c.data })));
  parts.push(']}');
  return new Blob(parts, { type: 'application/json' });
}

const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const count = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/** Validate one progress-history record; returns null if unusable. */
export function sanitizeHistoryRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { id, itemId, from, to, at } = raw;
  if (typeof id !== 'string' || !id || id.length > 200) return null;
  if (!((typeof itemId === 'string' && itemId) || Number.isFinite(itemId))) return null;
  if (count(from) == null || count(to) == null || !isIso(at)) return null;
  return {
    id,
    itemId,
    title: typeof raw.title === 'string' ? raw.title : '',
    type: typeof raw.type === 'string' ? raw.type : 'anime',
    from: count(from),
    to: count(to),
    at,
    ...(BOOK_UNITS.some((u) => u.value === raw.unit) ? { unit: raw.unit } : {}),
    ...(raw.viewing === true ? { viewing: true } : {}),
  };
}

/**
 * Read a parsed backup file (v1 or v2).
 * Returns { items, history, covers, skipped } or throws with a message for the
 * user. Covers are checked against their hashes when they are stored.
 */
export function parseBackup(data) {
  let rawItems;
  let rawHistory = [];
  let covers = [];
  if (Array.isArray(data)) {
    rawItems = data; // v1
  } else if (data && typeof data === 'object' && data.app === 'ayame' && Array.isArray(data.items)) {
    if (typeof data.version === 'number' && data.version > BACKUP_VERSION) {
      throw new Error('This backup was made by a newer version of Ayame. Update the app, then import it again.');
    }
    rawItems = data.items;
    rawHistory = Array.isArray(data.history) ? data.history : [];
    covers = (Array.isArray(data.covers) ? data.covers : []).filter(
      (c) => c && typeof c.hash === 'string' && typeof c.data === 'string'
    );
  } else {
    throw new Error('This file is not an Ayame backup.');
  }

  const items = rawItems.map(sanitizeImportedItem).filter(Boolean);
  // History for entries that aren't in the backup would never show up anywhere.
  const ids = new Set(items.map((i) => i.id));
  const history = rawHistory.map(sanitizeHistoryRecord).filter((h) => h && ids.has(h.itemId));
  const skipped = rawItems.length - items.length + (rawHistory.length - history.length);
  return { items, history, covers, skipped };
}
