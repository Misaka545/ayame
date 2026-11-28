import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getAllItems, putItem, putItems, deleteItem as dbDeleteItem,
  getHistoryForItem, putHistory, deleteHistory, subscribe,
} from '../lib/db';
import { prepareItemForSave } from '../lib/items';
import { latestRecord, planProgressRecord } from '../lib/history';

const EMPTY = [];

function progressUnit(type) {
  if (type === 'anime' || type === 'movie') return 'ep ';
  if (type === 'manga') return 'ch ';
  return '';
}

/**
 * The local library (IndexedDB) plus write helpers.
 * - Updates are applied to the UI immediately, then written in order.
 * - Progress changes are logged to history and can be undone from a toast;
 *   rapid clicks on the same entry merge into one toast/undo step.
 * - Deletes can be undone from a toast.
 */
export function useItems({ alert, toast }) {
  const [state, setState] = useState({ items: EMPTY, loaded: false });
  const itemsRef = useRef(EMPTY);
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const bursts = useRef(new Map()); // itemId -> { original, touched: Map<historyId, record|null> }

  const setItems = useCallback((updater) => {
    itemsRef.current = updater(itemsRef.current);
    setState({ items: itemsRef.current, loaded: true });
  }, []);

  const load = useCallback(() => {
    // Skip while our own writes are in flight; we reload when the queue drains.
    if (pending.current > 0) return;
    getAllItems().then(
      (items) => {
        if (pending.current > 0) return;
        itemsRef.current = items;
        setState({ items, loaded: true });
      },
      (err) => {
        console.error('Failed to load library:', err);
        alert('Could not open the local database. Your browser may be blocking storage for this site.', 'Storage Error');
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
        if (errorMessage) alert(errorMessage, 'Save Error');
      })
      .finally(() => {
        pending.current -= 1;
        if (pending.current === 0) load();
      });
    return run;
  }, [alert, load]);

  const replaceLocal = (item) =>
    setItems((list) => (list.some((i) => i.id === item.id) ? list.map((i) => (i.id === item.id ? item : i)) : [...list, item]));
  const removeLocal = (id) => setItems((list) => list.filter((i) => i.id !== id));

  const undoProgress = (itemId) => {
    const burst = bursts.current.get(itemId);
    if (!burst) return;
    bursts.current.delete(itemId);
    replaceLocal(burst.original);
    enqueue(async () => {
      await putItem(burst.original);
      for (const [id, original] of burst.touched) {
        if (original) await putHistory(original);
        else await deleteHistory(id);
      }
    }, 'Could not undo that change.');
  };

  // Write the history record for a progress change and show/refresh its Undo toast.
  const logProgress = async (prev, next) => {
    let burst = bursts.current.get(next.id);
    if (!burst) {
      burst = { original: prev, touched: new Map() };
      bursts.current.set(next.id, burst);
    }

    const last = latestRecord(await getHistoryForItem(next.id));
    const plan = planProgressRecord(prev, next, last);
    if (plan?.put) {
      if (plan.put.id != null) {
        if (!burst.touched.has(plan.put.id)) burst.touched.set(plan.put.id, last);
        await putHistory(plan.put);
      } else {
        const id = await putHistory(plan.put);
        burst.touched.set(id, null);
      }
    } else if (plan?.remove != null) {
      if (!burst.touched.has(plan.remove)) burst.touched.set(plan.remove, last);
      await deleteHistory(plan.remove);
    }

    const unit = progressUnit(next.type);
    const statusNote = next.status === 'completed' && burst.original.status !== 'completed' ? ' · Completed' : '';
    toast.show({
      key: `progress-${next.id}`,
      message: `${next.title} · ${unit}${burst.original.current || 0} → ${next.current}${statusNote}`,
      actionLabel: 'Undo',
      onAction: () => undoProgress(next.id),
      onClose: (reason) => {
        if (reason !== 'action') bursts.current.delete(next.id);
      },
    });
  };

  const addItem = (newItem) => {
    const item = prepareItemForSave(newItem, null);
    replaceLocal(item);
    return enqueue(() => putItem(item), 'Could not save this entry.');
  };

  const updateItem = (updated) => {
    const prev = itemsRef.current.find((i) => i.id === updated.id) || null;
    const next = prepareItemForSave(updated, prev);
    replaceLocal(next);
    const progressChanged = prev && (prev.current || 0) !== (next.current || 0);
    return enqueue(async () => {
      await putItem(next);
      if (progressChanged) await logProgress(prev, next);
    }, 'Could not save your changes.');
  };

  const deleteItem = (id) => {
    const prev = itemsRef.current.find((i) => i.id === id);
    if (!prev) return;
    removeLocal(id);
    enqueue(() => dbDeleteItem(id), 'Could not delete this entry.');
    toast.show({
      message: `Removed “${prev.title}”`,
      actionLabel: 'Undo',
      duration: 6000,
      onAction: () => {
        replaceLocal(prev);
        enqueue(() => putItem(prev), 'Could not restore this entry.');
      },
    });
  };

  // Writes already-sanitized entries; rejects so the caller can report failure.
  const importItems = (validItems) => enqueue(() => putItems(validItems));

  return {
    items: state.items,
    loading: !state.loaded,
    addItem,
    updateItem,
    deleteItem,
    importItems,
  };
}
