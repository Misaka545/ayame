// Local-only storage on IndexedDB. Everything lives in this browser/app profile.
// Other open tabs are told about changes through a BroadcastChannel.
//
// Sync-ready record bookkeeping (v2):
// - updatedAt: when the record's content last changed, on whichever device
//   made the change. Used to pick the winner when two devices disagree.
// - changedAt: when the record last changed *on this device* (a local edit or
//   receiving it from a peer). Used to find "what's new since we last synced".
// - deletedAt: deletes leave a small tombstone so peers learn about them.
// - receivedFrom: id of the peer this exact version came from (cleared by any
//   local write). Lets a sync skip sending a record back to the device that
//   just sent it.
//
// Covers: custom covers live in their own `covers` store as Blobs ({ hash,
// blob }), keyed by the SHA-256 of their canonical data: URL (coverData.js).
// Entries keep only `coverRef`, so a progress tap or a sync never copies the
// image, and loading the library never reads it: a cover is fetched only
// when it is about to be shown (useCoverSrc), and big Blobs stay on disk.
// Covers are exchanged with peers separately, only when a device lacks one.
//
// Each device also keeps its own notes on the covers it holds (`coverInfo`,
// never synced): { hash, size, usedAt, pending }. A phone keeps only as many
// covers as its space limit allows (coverLimit.js) and drops the ones shown
// least recently; the computer keeps them all, and a dropped cover loads from
// it again when it's shown. `pending` marks covers made or imported here that
// the computer doesn't have yet: they may be the only copy, so they're never
// dropped to make room.
import { isCoverHash } from './sha256';
import { coverFromDataUrl, dataUrlFromBlob } from './coverData';

let DB_NAME = 'ayame';
const DB_VERSION = 5;
const EPOCH = new Date(0).toISOString();

let dbPromise = null;

/**
 * Switch to another database name (closing the current connection). Used to
 * simulate two devices in one page when testing sync; the app never calls it.
 */
export async function selectDatabase(name) {
  if (dbPromise) {
    try {
      (await dbPromise).close();
    } catch {
      // already closed or failed to open
    }
  }
  dbPromise = null;
  DB_NAME = name;
}

export function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  // Fallback for non-secure contexts
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createHistoryStore(db) {
  const history = db.createObjectStore('history', { keyPath: 'id' });
  history.createIndex('itemId', 'itemId');
  history.createIndex('changedAt', 'changedAt');
}

function ensureChangedAtIndex(store) {
  if (!store.indexNames.contains('changedAt')) store.createIndex('changedAt', 'changedAt');
}

// v3 upgrade, record by record: give every record a changedAt (the index
// only lists records that have one) and move inline covers to `covers`.
function upgradeRecords(store, covers) {
  store.openCursor().onsuccess = (e) => {
    const cursor = e.target.result;
    if (!cursor) return;
    const r = cursor.value;
    let next = r;
    if (!r.changedAt) next = { ...next, changedAt: r.updatedAt || r.createdAt || r.at || EPOCH };
    const cover = covers && typeof r.coverUrl === 'string' && r.coverUrl.startsWith('data:') ? coverFromDataUrl(r.coverUrl) : null;
    if (cover) {
      covers.put({ hash: cover.hash, blob: cover.blob });
      next = { ...next, coverUrl: '', coverRef: cover.hash };
    }
    if (next !== r) cursor.update(next);
    cursor.continue();
  };
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const tx = req.transaction;
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('covers')) db.createObjectStore('covers', { keyPath: 'hash' });
      // v5: filled in by reconcileCoverInfo() at start-up.
      if (!db.objectStoreNames.contains('coverInfo')) db.createObjectStore('coverInfo', { keyPath: 'hash' });
      ensureChangedAtIndex(tx.objectStore('items'));

      if (!db.objectStoreNames.contains('history')) {
        createHistoryStore(db);
      } else if (event.oldVersion < 2) {
        // v1 used auto-increment numbers, which collide between devices.
        // Re-key every record with a UUID (keyPath can't change in place).
        tx.objectStore('history').getAll().onsuccess = (e) => {
          const records = e.target.result || [];
          db.deleteObjectStore('history');
          createHistoryStore(db);
          const store = tx.objectStore('history');
          for (const r of records) {
            store.put({ ...r, id: newId(), updatedAt: r.updatedAt || r.at, changedAt: r.at });
          }
        };
      }

      if (event.oldVersion > 0 && event.oldVersion < 3) {
        upgradeRecords(tx.objectStore('items'), tx.objectStore('covers'));
        // A v1 history store is rebuilt above with changedAt already set.
        if (event.oldVersion >= 2) {
          ensureChangedAtIndex(tx.objectStore('history'));
          upgradeRecords(tx.objectStore('history'), null);
        }
      }

      // v4: covers stored as text ({ hash, data }) become Blobs.
      if (event.oldVersion === 3) {
        tx.objectStore('covers').openCursor().onsuccess = (e) => {
          const cursor = e.target.result;
          if (!cursor) return;
          const { hash, data } = cursor.value;
          const cover = typeof data === 'string' ? coverFromDataUrl(data) : null;
          if (cover) cursor.update({ hash, blob: cover.blob });
          else if (!cursor.value.blob) cursor.delete();
          cursor.continue();
        };
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Let a newer version (another tab after an update) or a reset take over;
      // we reopen on the next access.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Database upgrade blocked by another open tab'));
  });
  dbPromise.catch(() => { dbPromise = null; });
  return dbPromise;
}

const promisify = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Run `fn(stores)` in one transaction; resolves with fn's result once committed.
async function transact(storeNames, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    const stores = Object.fromEntries(storeNames.map((n) => [n, tx.objectStore(n)]));
    let result;
    Promise.resolve(fn(stores)).then((r) => { result = r; }, (err) => { tx.abort(); reject(err); });
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

// ---- change notifications ----

const listeners = new Set();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('ayame-db') : null;

function notify(scope) {
  listeners.forEach((fn) => fn(scope));
  channel?.postMessage(scope);
}

if (channel) channel.onmessage = (e) => listeners.forEach((fn) => fn(e.data));

/** Subscribe to data changes ('items' | 'history' | 'covers'); returns an unsubscribe fn. */
/** Tell listeners (here and in other tabs) that `scope` changed. */
export const notifyScope = (scope) => notify(scope);

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// A local write: new content, so both timestamps move.
const stamp = ({ receivedFrom: _from, ...record }) => {
  const now = new Date().toISOString();
  return { ...record, updatedAt: now, changedAt: now };
};
const tombstone = (record) => {
  const now = new Date().toISOString();
  return { id: record.id, ...(record.itemId != null ? { itemId: record.itemId } : {}), deletedAt: now, updatedAt: now, changedAt: now };
};
const alive = (r) => !r.deletedAt;

// ---- covers ----

// A 10 MB image file as a data: URL (base64 adds a third), with room to spare.
const MAX_COVER_LENGTH = 14 * 1024 * 1024;

const infoFor = (hash, blob, { pending = false, usedAt = 0 } = {}) => ({ hash, size: blob.size, usedAt, pending });

/** Whether a write failed because the device (or the browser's share of it) is full. */
export const isQuotaError = (err) =>
  err?.name === 'QuotaExceededError' || /quota|no space|disk.*full/i.test(err?.message || '');

/**
 * The stored form of an entry: a newly chosen custom cover (a data: URL in
 * coverUrl) is saved to `covers` and replaced by its coverRef. A web cover
 * (http/https) replaces any custom one. Otherwise coverRef is kept as given.
 */
async function dehydrate(item, { covers, coverInfo }) {
  const { coverUrl } = item;
  if (typeof coverUrl === 'string' && coverUrl.startsWith('data:')) {
    const cover = coverFromDataUrl(coverUrl);
    if (!cover) {
      const { coverRef: _ref, ...rest } = item;
      return { ...rest, coverUrl: '' };
    }
    if (!(await promisify(covers.count(cover.hash)))) {
      await promisify(covers.put({ hash: cover.hash, blob: cover.blob }));
      // Chosen on this device: the computer doesn't have it yet.
      await promisify(coverInfo.put(infoFor(cover.hash, cover.blob, { pending: true, usedAt: Date.now() })));
    }
    return { ...item, coverUrl: '', coverRef: cover.hash };
  }
  if (coverUrl && item.coverRef !== undefined) {
    const { coverRef: _ref, ...rest } = item;
    return rest;
  }
  if (item.coverRef !== undefined && !isCoverHash(item.coverRef)) {
    const { coverRef: _ref, ...rest } = item;
    return rest;
  }
  return item;
}

/** One cover's image, or null if this device doesn't have it (yet). */
export async function getCoverBlob(hash) {
  if (!isCoverHash(hash)) return null;
  const record = await transact(['covers'], 'readonly', ({ covers }) => promisify(covers.get(hash)));
  return record?.blob || null;
}

/**
 * Covers for these hashes (the ones this device has) as { hash, data } with
 * data: URLs, for syncing and backups. With `maxBytes`, stops once about that
 * much is collected (always at least one cover), so large covers go in batches.
 */
export async function getCovers(hashes, { maxBytes = Infinity } = {}) {
  const wanted = [...new Set((Array.isArray(hashes) ? hashes : []).filter(isCoverHash))];
  if (!wanted.length) return [];
  // Blobs are collected in the transaction and read after it: it can't wait
  // on anything but its own requests.
  const records = await transact(['covers'], 'readonly', async ({ covers }) => {
    const out = [];
    let bytes = 0;
    for (const hash of wanted) {
      const record = await promisify(covers.get(hash));
      if (!record?.blob) continue;
      const size = Math.ceil(record.blob.size / 3) * 4; // as base64
      if (out.length && bytes + size > maxBytes) break;
      out.push(record);
      bytes += size;
    }
    return out;
  });
  return Promise.all(records.map(async ({ hash, blob }) => ({ hash, data: await dataUrlFromBlob(blob) })));
}

/** Which of these cover hashes this device has. */
export async function hasCovers(hashes) {
  const list = (Array.isArray(hashes) ? hashes : []).filter(isCoverHash);
  if (!list.length) return new Set();
  return transact(['covers'], 'readonly', async ({ covers }) => {
    const counts = await Promise.all(list.map((h) => promisify(covers.count(h))));
    return new Set(list.filter((_, i) => counts[i] > 0));
  });
}

/**
 * Store covers from a peer or a backup ({ hash, data }); each must be an image
 * whose canonical text matches its hash. Returns how many were new.
 * `pending`: the computer may not have them (a backup restored here).
 * `usedAt`: they're about to be shown.
 */
export async function putCovers(list, { pending = false, usedAt = 0 } = {}) {
  const valid = [];
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || !isCoverHash(c.hash) || typeof c.data !== 'string' || c.data.length > MAX_COVER_LENGTH) continue;
    const cover = coverFromDataUrl(c.data);
    if (cover && cover.text === c.data && cover.hash === c.hash) valid.push(cover);
  }
  if (!valid.length) return 0;
  const added = await transact(['covers', 'coverInfo'], 'readwrite', async ({ covers, coverInfo }) => {
    let n = 0;
    for (const { hash, blob } of valid) {
      if (await promisify(covers.count(hash))) continue;
      await promisify(covers.put({ hash, blob }));
      await promisify(coverInfo.put(infoFor(hash, blob, { pending, usedAt })));
      n += 1;
    }
    return n;
  });
  if (added) notify('covers');
  return added;
}

async function coverRefsAndKeys(stores) {
  const [items, keys] = await Promise.all([promisify(stores.items.getAll()), promisify(stores.covers.getAllKeys())]);
  // Most recently changed entries first, so a phone with little room fetches
  // the covers you're most likely to look at.
  const recent = items.filter(alive).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const refs = new Set(recent.map((i) => i.coverRef).filter(isCoverHash));
  return { refs, keys: new Set(keys) };
}

/** Covers that entries here point to but this device doesn't have, newest entries first. */
export async function missingCoverRefs() {
  return transact(['items', 'covers'], 'readonly', async (stores) => {
    const { refs, keys } = await coverRefsAndKeys(stores);
    return [...refs].filter((h) => !keys.has(h));
  });
}

/** Custom covers that entries use, as { hash, data }, for a backup file. */
export async function getCoversInUse() {
  const refs = await transact(['items', 'covers'], 'readonly', async (stores) => {
    const { refs, keys } = await coverRefsAndKeys(stores);
    return [...refs].filter((h) => keys.has(h));
  });
  return getCovers(refs);
}

/**
 * Make sure every stored cover has its coverInfo and drop info for covers
 * that are gone. Covers from before v5 might be the only copy, so they count
 * as pending until a sync shows the computer has them.
 */
export async function reconcileCoverInfo() {
  await transact(['covers', 'coverInfo'], 'readwrite', async ({ covers, coverInfo }) => {
    const [keys, infoKeys] = await Promise.all([promisify(covers.getAllKeys()), promisify(coverInfo.getAllKeys())]);
    const have = new Set(keys);
    const known = new Set(infoKeys);
    for (const hash of infoKeys) if (!have.has(hash)) await promisify(coverInfo.delete(hash));
    for (const hash of keys) {
      if (known.has(hash)) continue;
      const record = await promisify(covers.get(hash));
      if (record?.blob) await promisify(coverInfo.put(infoFor(hash, record.blob, { pending: true })));
    }
  });
}

/** Covers held on this device: { count, bytes, pending: [hash], hashes: [hash] }. */
export async function getCoverUsage() {
  const all = await transact(['coverInfo'], 'readonly', ({ coverInfo }) => promisify(coverInfo.getAll()));
  return {
    count: all.length,
    bytes: all.reduce((n, i) => n + (i.size || 0), 0),
    pending: all.filter((i) => i.pending).map((i) => i.hash),
    hashes: all.map((i) => i.hash),
  };
}

/** The computer has these now: they no longer have to stay on this device. */
export async function markCoversOnHost(hashes) {
  const list = (Array.isArray(hashes) ? hashes : []).filter(isCoverHash);
  if (!list.length) return;
  await transact(['coverInfo'], 'readwrite', async ({ coverInfo }) => {
    for (const hash of list) {
      const info = await promisify(coverInfo.get(hash));
      if (info?.pending) await promisify(coverInfo.put({ ...info, pending: false }));
    }
  });
}

// When covers were last shown, written in batches (scrolling shows many).
const touched = new Set();
let touchTimer = null;

async function flushTouches() {
  touchTimer = null;
  const list = [...touched];
  touched.clear();
  const now = Date.now();
  try {
    await transact(['coverInfo'], 'readwrite', async ({ coverInfo }) => {
      for (const hash of list) {
        const info = await promisify(coverInfo.get(hash));
        if (info) await promisify(coverInfo.put({ ...info, usedAt: now }));
      }
    });
  } catch (err) {
    console.error('Could not note which covers were shown:', err);
  }
}

/** Note that a cover was just shown, so it's among the last to be dropped. */
export function touchCover(hash) {
  if (!isCoverHash(hash)) return;
  touched.add(hash);
  if (!touchTimer) touchTimer = setTimeout(flushTouches, 3000);
}

/**
 * Drop the covers shown least recently until the ones on this device take at
 * most `maxBytes`. Pending covers and those in `keep` (on screen) are never
 * dropped. Entries keep their coverRef, so a dropped cover loads from the
 * computer again when it's shown. Returns { count, bytes }.
 */
export async function evictCovers(maxBytes, { keep = [] } = {}) {
  const protect = new Set(keep);
  const removed = await transact(['covers', 'coverInfo'], 'readwrite', async ({ covers, coverInfo }) => {
    const all = await promisify(coverInfo.getAll());
    let total = all.reduce((n, i) => n + (i.size || 0), 0);
    const out = [];
    if (total <= maxBytes) return out;
    const candidates = all.filter((i) => !i.pending && !protect.has(i.hash)).sort((a, b) => a.usedAt - b.usedAt);
    for (const info of candidates) {
      if (total <= maxBytes) break;
      await promisify(covers.delete(info.hash));
      await promisify(coverInfo.delete(info.hash));
      total -= info.size || 0;
      out.push(info);
    }
    return out;
  });
  if (removed.length) notify('covers');
  return { count: removed.length, bytes: removed.reduce((n, i) => n + (i.size || 0), 0) };
}

/** Delete covers no entry uses any more (replaced or deleted). Returns { count, bytes }. */
export async function pruneCovers() {
  const removed = await transact(['items', 'covers', 'coverInfo'], 'readwrite', async (stores) => {
    const { refs, keys } = await coverRefsAndKeys(stores);
    const unused = [...keys].filter((h) => !refs.has(h));
    const records = await Promise.all(unused.map((h) => promisify(stores.covers.get(h))));
    await Promise.all(unused.flatMap((h) => [promisify(stores.covers.delete(h)), promisify(stores.coverInfo.delete(h))]));
    return records.filter(Boolean);
  });
  if (removed.length) notify('covers');
  return { count: removed.length, bytes: removed.reduce((n, c) => n + (c.blob?.size || 0), 0) };
}

/**
 * Roughly how much space each kind of data takes on this device, with how
 * many there are. covers.inLibrary: how many custom covers the entries use,
 * whether or not this device holds them.
 */
export async function getStorageBreakdown() {
  const [items, history, covers] = await transact(['items', 'history', 'coverInfo'], 'readonly', (s) =>
    Promise.all([promisify(s.items.getAll()), promisify(s.history.getAll()), promisify(s.coverInfo.getAll())])
  );
  const size = (list, of) => list.reduce((n, r) => n + of(r), 0);
  const json = (r) => JSON.stringify(r).length;
  const inLibrary = new Set(items.filter(alive).map((i) => i.coverRef).filter(isCoverHash)).size;
  return {
    covers: { count: covers.length, bytes: size(covers, (c) => c.size || 0), inLibrary },
    items: { count: items.filter(alive).length, bytes: size(items, json) },
    history: { count: history.filter(alive).length, bytes: size(history, json) },
  };
}

// ---- items ----

/** Live entries. Custom covers are only referenced (coverRef), never loaded here. */
export async function getAllItems() {
  const items = await transact(['items'], 'readonly', ({ items }) => promisify(items.getAll()));
  return items.filter(alive);
}

const writeItem = async (stores, item) => promisify(stores.items.put(stamp(await dehydrate(item, stores))));

export async function putItem(item) {
  await transact(['items', 'covers', 'coverInfo'], 'readwrite', (stores) => writeItem(stores, item));
  notify('items');
}

export async function putItems(list) {
  await putItemsAndHistory(list);
}

/** Write entries and history records together: all of them, or none on failure. */
export async function putItemsAndHistory(itemList, historyList = []) {
  await transact(['items', 'covers', 'coverInfo', 'history'], 'readwrite', (stores) =>
    Promise.all([
      ...itemList.map((i) => writeItem(stores, i)),
      ...historyList.map((h) => promisify(stores.history.put(stamp(h)))),
    ])
  );
  notify('items');
  if (historyList.length) notify('history');
}

export async function deleteItem(id) {
  await transact(['items'], 'readwrite', ({ items }) => promisify(items.put(tombstone({ id }))));
  notify('items');
}

// ---- history (progress log) ----

export async function getAllHistory() {
  const all = await transact(['history'], 'readonly', ({ history }) => promisify(history.getAll()));
  return all.filter(alive);
}

export async function getHistoryForItem(itemId) {
  const all = await transact(['history'], 'readonly', ({ history }) =>
    promisify(history.index('itemId').getAll(IDBKeyRange.only(itemId)))
  );
  return all.filter(alive);
}

/** Insert or replace a history record; returns its id. */
export async function putHistory(record) {
  const withId = record.id != null ? record : { ...record, id: newId() };
  await transact(['history'], 'readwrite', ({ history }) => promisify(history.put(stamp(withId))));
  notify('history');
  return withId.id;
}

export async function deleteHistory(id) {
  await transact(['history'], 'readwrite', async ({ history }) => {
    const existing = await promisify(history.get(id));
    return promisify(history.put(tombstone(existing || { id })));
  });
  notify('history');
}

// ---- sync support ----

const SYNC_STORES = ['items', 'history'];

// The device-local bookkeeping fields never travel to a peer.
const forPeer = ({ changedAt: _c, receivedFrom: _f, ...rest }) => rest;

/**
 * Every record (including tombstones) that changed on this device after
 * `since`, minus versions that came from `excludeFrom` (it already has them).
 */
export async function getChangesSince(since, { excludeFrom } = {}) {
  return transact(SYNC_STORES, 'readonly', async (stores) => {
    const out = {};
    for (const name of SYNC_STORES) {
      // Only the records changed since then are read (changedAt index).
      const changed = await promisify(
        since ? stores[name].index('changedAt').getAll(IDBKeyRange.lowerBound(since, true)) : stores[name].getAll()
      );
      out[name] = changed
        .filter((r) => excludeFrom == null || r.receivedFrom !== excludeFrom)
        .map(forPeer);
    }
    return out;
  });
}

// Last-writer-wins: newer updatedAt wins; exact ties pick a stable winner
// (tombstones first, then the larger serialisation) so every device agrees.
function incomingWins(local, incoming) {
  if (!local) return true;
  const a = local.updatedAt || '';
  const b = incoming.updatedAt || '';
  if (b !== a) return b > a;
  if (!!incoming.deletedAt !== !!local.deletedAt) return !!incoming.deletedAt;
  return JSON.stringify(forPeer(incoming)) > JSON.stringify(forPeer(local));
}

const validId = (id) => (typeof id === 'string' && id.length > 0 && id.length <= 200) || Number.isFinite(id);

/**
 * Merge changes received from peer `from`; returns how many records were taken.
 * Malformed records are skipped rather than failing the whole sync.
 */
export async function applyRemoteChanges(changes, { from } = {}) {
  const now = new Date().toISOString();
  const applied = await transact([...SYNC_STORES, 'covers', 'coverInfo'], 'readwrite', async (stores) => {
    const counts = {};
    for (const name of SYNC_STORES) {
      counts[name] = 0;
      const list = Array.isArray(changes?.[name]) ? changes[name] : [];
      for (const incoming of list) {
        if (!incoming || typeof incoming !== 'object' || !validId(incoming.id)) continue;
        if (incoming.updatedAt != null && typeof incoming.updatedAt !== 'string') continue;
        // A peer's records already carry coverRefs (kept as they are, even if
        // the image hasn't arrived yet); an inline cover is moved out like ours.
        const inlineCover = name === 'items' && typeof incoming.coverUrl === 'string' && incoming.coverUrl.startsWith('data:');
        const candidate = inlineCover ? await dehydrate(forPeer(incoming), stores) : forPeer(incoming);
        const local = await promisify(stores[name].get(incoming.id));
        if (incomingWins(local, candidate)) {
          const record = { ...candidate, changedAt: now };
          if (from != null) record.receivedFrom = from;
          await promisify(stores[name].put(record));
          counts[name] += 1;
        }
      }
    }
    return counts;
  });
  if (applied.items) notify('items');
  if (applied.history) notify('history');
  return applied;
}

// ---- small key/value store (device id, sync watermarks) ----

export function getMeta(key) {
  return transact(['meta'], 'readonly', ({ meta }) => promisify(meta.get(key)));
}

export function setMeta(key, value) {
  return transact(['meta'], 'readwrite', ({ meta }) => promisify(meta.put(value, key)));
}

// ---- storage health ----

/** Ask the browser not to evict our data under storage pressure. */
export async function requestPersistentStorage() {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function getStorageInfo() {
  try {
    const [estimate, persisted] = await Promise.all([
      navigator.storage?.estimate?.() ?? null,
      navigator.storage?.persisted?.() ?? false,
    ]);
    return { usage: estimate?.usage ?? null, quota: estimate?.quota ?? null, persisted };
  } catch {
    return { usage: null, quota: null, persisted: false };
  }
}
