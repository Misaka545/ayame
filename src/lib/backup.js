// Backup files: a snapshot of the library and its progress history.
//
// v2 (current): { app: 'ayame', version: 2, exportedAt, items: [...], history: [...] }
// v1 (older):   a bare array of entries, with no history. Still accepted.
import { sanitizeImportedItem } from './items';

export const BACKUP_VERSION = 2;

// Device-local sync bookkeeping never goes into a backup.
const snapshot = ({ changedAt: _c, receivedFrom: _f, deletedAt: _d, ...rest }) => rest;

export function buildBackup(items, history, now = new Date()) {
  return {
    app: 'ayame',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    items: items.filter((i) => !i.deletedAt).map(snapshot),
    history: history.filter((h) => !h.deletedAt).map(snapshot),
  };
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
  };
}

/**
 * Read a parsed backup file (v1 or v2).
 * Returns { items, history, skipped } or throws with a message for the user.
 */
export function parseBackup(data) {
  let rawItems;
  let rawHistory = [];
  if (Array.isArray(data)) {
    rawItems = data; // v1
  } else if (data && typeof data === 'object' && data.app === 'ayame' && Array.isArray(data.items)) {
    if (typeof data.version === 'number' && data.version > BACKUP_VERSION) {
      throw new Error('This backup was made by a newer version of Ayame. Update the app, then import it again.');
    }
    rawItems = data.items;
    rawHistory = Array.isArray(data.history) ? data.history : [];
  } else {
    throw new Error('This file is not an Ayame backup.');
  }

  const items = rawItems.map(sanitizeImportedItem).filter(Boolean);
  // History for entries that aren't in the backup would never show up anywhere.
  const ids = new Set(items.map((i) => i.id));
  const history = rawHistory.map(sanitizeHistoryRecord).filter((h) => h && ids.has(h.itemId));
  const skipped = rawItems.length - items.length + (rawHistory.length - history.length);
  return { items, history, skipped };
}
