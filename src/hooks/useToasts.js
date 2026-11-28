import { useCallback, useEffect, useRef, useState } from 'react';

let nextId = 1;

/**
 * Small toast queue. A toast with the same `key` as a visible one replaces it
 * and restarts its timer (used to merge rapid +1 clicks into one Undo toast).
 *
 * show({ key?, message, actionLabel?, onAction?, duration?, onClose? })
 * `onClose(reason)` runs once when the toast leaves: 'timeout' | 'action' | 'dismiss' | 'replaced'.
 */
export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const timers = useRef(new Map());
  const entries = useRef(new Map()); // id -> toast (for onClose callbacks)

  const remove = useCallback((id, reason) => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    const toast = entries.current.get(id);
    entries.current.delete(id);
    setToasts((list) => list.filter((t) => t.id !== id));
    toast?.onClose?.(reason);
  }, []);

  const show = useCallback((options) => {
    const { key, duration = 5000 } = options;
    const existing = key ? [...entries.current.values()].find((t) => t.key === key) : null;
    const id = existing ? existing.id : nextId++;
    const toast = { ...options, id };

    clearTimeout(timers.current.get(id));
    entries.current.set(id, toast);
    timers.current.set(id, setTimeout(() => remove(id, 'timeout'), duration));

    setToasts((list) => {
      const others = list.filter((t) => t.id !== id);
      // Keep at most 3 on screen
      return [...others, toast].slice(-3);
    });
    return id;
  }, [remove]);

  const runAction = useCallback((id) => {
    const toast = entries.current.get(id);
    remove(id, 'action');
    toast?.onAction?.();
  }, [remove]);

  const dismiss = useCallback((id) => remove(id, 'dismiss'), [remove]);

  // Clear pending timers on unmount
  useEffect(() => {
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  return { toasts, show, dismiss, runAction };
}
