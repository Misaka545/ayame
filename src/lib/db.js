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
// Covers (v3): custom covers (data: URLs) live in their own `covers` store,
// keyed by the SHA-256 of their content. Entries keep only `coverRef`, so a
// progress tap or a sync no longer copies the whole image; covers are
// exchanged separately, only when a device lacks one. Reads put the image
// back into `coverUrl`, so the rest of the app never sees the difference.
import { isCoverHash, sha256Hex } from './sha256';

let DB_NAME = 'ayame';
const DB_VERSION = 3;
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
    if (covers && typeof r.coverUrl === 'string' && r.coverUrl.startsWith('data:')) {
      const hash = sha256Hex(r.coverUrl);
      covers.put({ hash, data: r.coverUrl });
      next = { ...next, coverUrl: '', coverRef: hash };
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

/** Subscribe to data changes ('items' | 'history'); returns an unsubscribe fn. */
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

// The image last read or written for each cover hash. Re-saving an entry
// (every progress tap) then neither re-hashes nor re-writes its cover.
const coverCache = new Map();

const MAX_COVER_LENGTH = 2 * 1024 * 1024;
const isCoverData = (v) => typeof v === 'string' && v.startsWith('data:image/') && v.length <= MAX_COVER_LENGTH;

/** The stored form of an entry: a custom cover becomes a coverRef. */
async function dehydrate(item, covers) {
  const { coverUrl, coverRef } = item;
  if (typeof coverUrl === 'string' && coverUrl.startsWith('data:')) {
    const hash = coverRef && coverCache.get(coverRef) === coverUrl ? coverRef : sha256Hex(coverUrl);
    if (coverCache.get(hash) !== coverUrl) {
      await promisify(covers.put({ hash, data: coverUrl }));
      coverCache.set(hash, coverUrl);
    }
    return { ...item, coverUrl: '', coverRef: hash };
  }
  if (coverRef) {
    // A web cover replaced the custom one, or it was removed: drop the ref.
    // It stays only while the image hasn't arrived from a peer yet.
    const waiting = !coverUrl && !coverCache.has(coverRef) && !(await promisify(covers.count(coverRef)));
    if (!waiting) {
      const { coverRef: _ref, ...rest } = item;
      return rest;
    }
  }
  return item;
}

/** Entries as the app uses them: coverUrl holds the image again. */
function hydrate(items, coverRecords) {
  coverCache.clear();
  for (const c of coverRecords) coverCache.set(c.hash, c.data);
  return items.map((i) => (i.coverRef ? { ...i, coverUrl: coverCache.get(i.coverRef) || '' } : i));
}

/** Cover records for these hashes (the ones this device has). */
export async function getCovers(hashes) {
  const wanted = [...new Set((Array.isArray(hashes) ? hashes : []).filter(isCoverHash))];
  if (!wanted.length) return [];
  return transact(['covers'], 'readonly', async ({ covers }) => {
    const found = await Promise.all(wanted.map((h) => promisify(covers.get(h))));
    return found.filter(Boolean);
  });
}

/** Store covers from a peer; each must match its hash. Returns how many were new. */
export async function putCovers(list) {
  const valid = (Array.isArray(list) ? list : []).filter(
    (c) => c && isCoverHash(c.hash) && isCoverData(c.data) && sha256Hex(c.data) === c.hash
  );
  if (!valid.length) return 0;
  const added = await transact(['covers'], 'readwrite', async ({ covers }) => {
    let n = 0;
    for (const { hash, data } of valid) {
      if (!(await promisify(covers.count(hash)))) n += 1;
      await promisify(covers.put({ hash, data }));
    }
    return n;
  });
  for (const { hash, data } of valid) coverCache.set(hash, data);
  if (added) notify('items');
  return added;
}

async function coverRefsAndKeys(stores) {
  const [items, keys] = await Promise.all([promisify(stores.items.getAll()), promisify(stores.covers.getAllKeys())]);
  const refs = new Set(items.filter(alive).map((i) => i.coverRef).filter(isCoverHash));
  return { refs, keys: new Set(keys) };
}

/** Covers that entries here point to but this device doesn't have yet. */
export async function missingCoverRefs() {
  return transact(['items', 'covers'], 'readonly', async (stores) => {
    const { refs, keys } = await coverRefsAndKeys(stores);
    return [...refs].filter((h) => !keys.has(h));
  });
}

/** Delete covers no entry uses any more (replaced or deleted). */
export async function pruneCovers() {
  const removed = await transact(['items', 'covers'], 'readwrite', async (stores) => {
    const { refs, keys } = await coverRefsAndKeys(stores);
    const unused = [...keys].filter((h) => !refs.has(h));
    await Promise.all(unused.map((h) => promisify(stores.covers.delete(h))));
    return unused;
  });
  removed.forEach((h) => coverCache.delete(h));
  return removed.length;
}

// ---- items ----

export async function getAllItems() {
  const [items, covers] = await transact(['items', 'covers'], 'readonly', (s) =>
    Promise.all([promisify(s.items.getAll()), promisify(s.covers.getAll())])
  );
  return hydrate(items.filter(alive), covers);
}

const writeItem = async (stores, item) => promisify(stores.items.put(stamp(await dehydrate(item, stores.covers))));

export async function putItem(item) {
  await transact(['items', 'covers'], 'readwrite', (stores) => writeItem(stores, item));
  notify('items');
}

export async function putItems(list) {
  await putItemsAndHistory(list);
}

/** Write entries and history records together: all of them, or none on failure. */
export async function putItemsAndHistory(itemList, historyList = []) {
  await transact(['items', 'covers', 'history'], 'readwrite', (stores) =>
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
  const applied = await transact([...SYNC_STORES, 'covers'], 'readwrite', async (stores) => {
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
        const candidate = inlineCover ? await dehydrate(forPeer(incoming), stores.covers) : forPeer(incoming);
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
