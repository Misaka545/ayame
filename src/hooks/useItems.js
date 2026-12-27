import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAllItems, putCovers, putItem, putItems, putItemsAndHistory, deleteItem as dbDeleteItem,
  getHistoryForItem, putHistory, deleteHistory, subscribe,
} from '../lib/db';
import { prepareItemForSave } from '../lib/items';
import { isMovie, migrateLegacyType, timesWatched } from '../lib/mediaTypes';
import { latestRecord, planProgressRecord, planViewingRecords } from '../lib/history';

const EMPTY = [];

// Write the history record for a progress change (no toast: -/+ is
// instantly reversible by pressing the other button).
async function logProgress(prev, next) {
  const records = await getHistoryForItem(next.id);
  if (isMovie(next)) {
    const plan = planViewingRecords(prev, next, records);
    for (const record of plan.put) await putHistory(record);
    for (const id of plan.remove) await deleteHistory(id);
    return;
  }
  const plan = planProgressRecord(prev, next, latestRecord(records));
  if (plan?.put) await putHistory(plan.put);
  else if (plan?.remove != null) await deleteHistory(plan.remove);
}

/**
 * The local library (IndexedDB) plus write helpers.
 * - Updates are applied to the UI immediately, then written in order.
 * - Progress changes are logged to history (rapid clicks merge into one record).
 * - Deletes can be undone from a toast.
 */
export function useItems({ alert, showToast }) {
  const [state, setState] = useState({ items: EMPTY, loaded: false });
  const itemsRef = useRef(EMPTY);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);

  const setItems = useCallback((updater) => {
    itemsRef.current = updater(itemsRef.current);
    setState({ items: itemsRef.current, loaded: true });
  }, []);

  const load = useCallback(() => {
    // Skip while our own writes are in flight; we reload when the queue drains.
    if (pending.current > 0) return;
    getAllItems().then(
      (stored) => {
        if (pending.current > 0) return;
        // Entries of a type that no longer exists (Magazine), and movies "in
        // progress", are shown the new way and saved that way, so other
        // devices get it too.
        const migrated = [];
        const items = stored.map((item) => {
          const next = migrateLegacyType(item);
          if (!next) return item;
          migrated.push(next);
          return next;
        });
        if (migrated.length) {
          putItems(migrated).catch((err) => console.error('Could not update old entries:', err));
        }
        itemsRef.current = items;
        setState({ items, loaded: true });
      },
      (err) => {
        console.error('Failed to load library:', err);
        alert('Your browser may be blocking storage for this site.', 'Couldn’t open your library', { tone: 'error' });
        setState((s) => ({ ...s, loaded: true }));
      }
    );
  }, [alert]);

  useEffect(() => {
    load();
    return subscribe((scope) => {
      if (scope === 'items') load();
    });
  }, [load]);

  // Run writes one after another; report failures and resync from disk.
  const enqueue = useCallback((job, errorMessage) => {
    pending.current += 1;
    const run = queue.current.then(job);
    queue.current = run
      .catch((err) => {
        console.error(err);
        if (errorMessage) alert(errorMessage, 'Couldn’t save', { tone: 'error' });
      })
      .finally(() => {
        pending.current -= 1;
        if (pending.current === 0) load();
      });
    return run;
  }, [alert, load]);

  // Handlers are stable (useCallback) so memoized cards skip re-rendering
  // when another entry changes.
  const replaceLocal = useCallback((item) =>
    setItems((list) => (list.some((i) => i.id === item.id) ? list.map((i) => (i.id === item.id ? item : i)) : [...list, item])), [setItems]);
  const removeLocal = useCallback((id) => setItems((list) => list.filter((i) => i.id !== id)), [setItems]);

  const addItem = useCallback((newItem) => {
    const item = prepareItemForSave(newItem, null);
    replaceLocal(item);
    return enqueue(() => putItem(item), 'Could not save this entry.');
  }, [enqueue, replaceLocal]);

  const updateItem = useCallback((updated) => {
    const prev = itemsRef.current.find((i) => i.id === updated.id) || null;
    const next = prepareItemForSave(updated, prev);
    replaceLocal(next);
    const progressChanged = prev && (isMovie(next)
      ? timesWatched(prev) !== timesWatched(next)
      : (prev.current || 0) !== (next.current || 0));
    return enqueue(async () => {
      await putItem(next);
      if (progressChanged) await logProgress(prev, next);
    }, 'Could not save your changes.');
  }, [enqueue, replaceLocal]);

  const deleteItem = useCallback((id) => {
    const prev = itemsRef.current.find((i) => i.id === id);
    if (!prev) return;
    removeLocal(id);
    enqueue(() => dbDeleteItem(id), 'Could not delete this entry.');
    showToast({
      message: `Removed “${prev.title}”`,
      actionLabel: 'Undo',
      duration: 6000,
      onAction: () => {
        replaceLocal(prev);
        enqueue(() => putItem(prev), 'Could not restore this entry.');
      },
    });
  }, [enqueue, replaceLocal, removeLocal, showToast]);

  // Writes already-sanitized entries (and, from a backup, their history) in
  // one go; rejects so the caller can report failure.
  const importItems = useCallback(
    (validItems, historyRecords = [], covers = []) =>
      enqueue(async () => {
        // Covers first, so entries never point at one that failed to save.
        // The computer may not have these yet, so they stay on this device.
        if (covers.length) await putCovers(covers, { pending: true });
        await putItemsAndHistory(validItems, historyRecords);
      }),
    [enqueue]
  );

  return {
    items: state.items,
    loading: !state.loaded,
    addItem,
    updateItem,
    deleteItem,
    importItems,
  };
}
