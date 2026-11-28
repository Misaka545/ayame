import { useEffect, useState } from 'react';
import { getAllHistory, getHistoryForItem, subscribe } from '../lib/db';

const EMPTY = [];

// All progress-history records, kept fresh as new ones are written.
export function useHistory() {
  const [records, setRecords] = useState(EMPTY);

  useEffect(() => {
    let alive = true;
    const load = () => getAllHistory().then((r) => alive && setRecords(r)).catch(console.error);
    load();
    const unsubscribe = subscribe((scope) => {
      if (scope === 'history') load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  return records;
}

// History for one entry, newest first; only loads while `enabled`.
export function useItemHistory(itemId, enabled) {
  const [state, setState] = useState({ itemId: null, records: EMPTY });

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = () =>
      getHistoryForItem(itemId)
        .then((r) => alive && setState({ itemId, records: [...r].sort((a, b) => b.at.localeCompare(a.at)) }))
        .catch(console.error);
    load();
    const unsubscribe = subscribe((scope) => {
      if (scope === 'history') load();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [itemId, enabled]);

  return state.itemId === itemId ? state.records : EMPTY;
}
