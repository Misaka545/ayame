import { useEffect, useRef } from 'react';
import { applyWidgetSteps, takeWidgetSteps, updateHomeWidget } from '../lib/homeWidget';
import { isNativeApp } from '../lib/platform';

/**
 * Android: keeps the home-screen widget's list current, and applies the +1
 * taps made on it (as ordinary updates, so they land in history and sync)
 * when the app opens or comes back to the foreground.
 */
export function useHomeWidget({ items, loading, updateItem }) {
  const latest = useRef({ items, updateItem });

  useEffect(() => {
    latest.current = { items, updateItem };
  }, [items, updateItem]);

  useEffect(() => {
    if (!isNativeApp() || loading) return;
    const timer = setTimeout(() => {
      updateHomeWidget(items).catch((err) => console.warn('Widget update failed:', err));
    }, 500);
    return () => clearTimeout(timer);
  }, [items, loading]);

  // Covers that couldn't be loaded (offline) are tried again
  useEffect(() => {
    if (!isNativeApp() || loading) return;
    const retry = () => {
      if (document.visibilityState !== 'visible') return;
      updateHomeWidget(latest.current.items).catch((err) => console.warn('Widget update failed:', err));
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    return () => {
      window.removeEventListener('online', retry);
      document.removeEventListener('visibilitychange', retry);
    };
  }, [loading]);

  useEffect(() => {
    if (!isNativeApp() || loading) return;
    const apply = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        for (const [id, n] of await takeWidgetSteps()) {
          const item = latest.current.items.find((i) => String(i.id) === id);
          const next = item && applyWidgetSteps(item, n);
          if (next) latest.current.updateItem(next);
        }
      } catch (err) {
        console.warn('Could not apply widget taps:', err);
      }
    };
    apply();
    document.addEventListener('visibilitychange', apply);
    return () => document.removeEventListener('visibilitychange', apply);
  }, [loading]);
}
