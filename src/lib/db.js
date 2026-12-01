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
//   just sent it, which matters because covers are stored inline.

let DB_NAME = 'ayame';
const DB_VERSION = 2;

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

// ---- items ----

export async function getAllItems() {
  const all = await transact(['items'], 'readonly', ({ items }) => promisify(items.getAll()));
  return all.filter(alive);
}

export async function putItem(item) {
  await transact(['items'], 'readwrite', ({ items }) => promisify(items.put(stamp(item))));
  notify('items');
}

export async function putItems(list) {
  await transact(['items'], 'readwrite', ({ items }) => Promise.all(list.map((i) => promisify(items.put(stamp(i))))));
  notify('items');
}

/** Write entries and history records together: all of them, or none on failure. */
export async function putItemsAndHistory(itemList, historyList = []) {
  await transact(['items', 'history'], 'readwrite', ({ items, history }) =>
    Promise.all([
      ...itemList.map((i) => promisify(items.put(stamp(i)))),
      ...historyList.map((h) => promisify(history.put(stamp(h)))),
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
const changedTime = (r) => r.changedAt || r.updatedAt || r.createdAt || '';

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
      const all = await promisify(stores[name].getAll());
      out[name] = all
        .filter((r) => (!since || changedTime(r) > since) && (excludeFrom == null || r.receivedFrom !== excludeFrom))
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
  const applied = await transact(SYNC_STORES, 'readwrite', async (stores) => {
    const counts = {};
    for (const name of SYNC_STORES) {
      counts[name] = 0;
      const list = Array.isArray(changes?.[name]) ? changes[name] : [];
      for (const incoming of list) {
        if (!incoming || typeof incoming !== 'object' || !validId(incoming.id)) continue;
        if (incoming.updatedAt != null && typeof incoming.updatedAt !== 'string') continue;
        const local = await promisify(stores[name].get(incoming.id));
        if (incomingWins(local, incoming)) {
          const record = { ...forPeer(incoming), changedAt: now };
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
