// Local-only storage on IndexedDB. Everything lives in this browser/app profile;
// nothing is sent to a server. Other open tabs are told about changes through a
// BroadcastChannel so they refresh too.

const DB_NAME = 'ayame';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('items')) {
        db.createObjectStore('items', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('history')) {
        const history = db.createObjectStore('history', { keyPath: 'id', autoIncrement: true });
        history.createIndex('itemId', 'itemId');
        history.createIndex('at', 'at');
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

// ---- items ----

export function getAllItems() {
  return transact(['items'], 'readonly', ({ items }) => promisify(items.getAll()));
}

export async function putItem(item) {
  await transact(['items'], 'readwrite', ({ items }) => promisify(items.put(item)));
  notify('items');
}

export async function putItems(list) {
  await transact(['items'], 'readwrite', ({ items }) => Promise.all(list.map((i) => promisify(items.put(i)))));
  notify('items');
}

export async function deleteItem(id) {
  await transact(['items'], 'readwrite', ({ items }) => promisify(items.delete(id)));
  notify('items');
}

// ---- history (progress log) ----

export function getAllHistory() {
  return transact(['history'], 'readonly', ({ history }) => promisify(history.getAll()));
}

export function getHistoryForItem(itemId) {
  return transact(['history'], 'readonly', ({ history }) =>
    promisify(history.index('itemId').getAll(IDBKeyRange.only(itemId)))
  );
}

/** Insert or replace a history record; returns its id. */
export async function putHistory(record) {
  const id = await transact(['history'], 'readwrite', ({ history }) => promisify(history.put(record)));
  notify('history');
  return id;
}

export async function deleteHistory(id) {
  await transact(['history'], 'readwrite', ({ history }) => promisify(history.delete(id)));
  notify('history');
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
