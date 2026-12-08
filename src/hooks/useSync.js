import { useCallback, useEffect, useRef, useState } from 'react';
import { getPairedHost, syncWithPairedHost } from '../lib/sync';
import { findPairedHost, httpTransport, initDesktopSync, isDesktopApp } from '../lib/platform';
import { enforceCoverLimit, retryCoverRequests } from '../lib/coverCache';
import { subscribe } from '../lib/db';

const AUTO_SYNC_GAP_MS = 60_000;
// While the app is open: every few minutes, and soon after an edit here.
const PERIODIC_MS = 5 * 60_000;
const AFTER_EDIT_MS = 15_000;
// A sync writes what it received, which looks like an edit; ignore that.
const QUIET_AFTER_SYNC_MS = 3_000;

/**
 * Sync wiring for the whole app.
 * - Desktop: answer phones' sync requests and toast when one finishes.
 * - Phone/browser: sync with the paired computer on start, whenever the app
 *   comes back to the foreground (at most once a minute), every few minutes
 *   while it is open, shortly after edits, and on demand. If the computer's
 *   address changed, the Android app finds it again on the Wi-Fi.
 */
export function useSync({ showToast }) {
  const [state, setState] = useState({ running: false, lastSyncAt: null, lastResult: null, error: null });
  const running = useRef(false);
  const lastAuto = useRef(0);
  const quietUntil = useRef(0);

  useEffect(() => {
    initDesktopSync((response, request) => {
      const got = (response.received?.items || 0) + (response.received?.history || 0);
      showToast({ message: `Synced with ${request.deviceName || 'a device'}${got ? ` · ${got} change${got === 1 ? '' : 's'} received` : ''}` });
    });
  }, [showToast]);

  const syncNow = useCallback(async ({ silent = false } = {}) => {
    if (isDesktopApp() || running.current) return;
    if (!(await getPairedHost())) return;
    running.current = true;
    setState((s) => ({ ...s, running: true, error: null }));
    try {
      const result = await syncWithPairedHost(httpTransport, undefined, { findHost: findPairedHost });
      retryCoverRequests();
      enforceCoverLimit().catch((err) => console.error('Could not apply the cover limit:', err));
      setState({ running: false, lastSyncAt: new Date().toISOString(), lastResult: result, error: null });
      if (!silent) showToast({ message: `Synced with ${result.peer.name || 'your computer'} · ↑${result.sent} ↓${result.received}` });
    } catch (err) {
      setState((s) => ({ ...s, running: false, error: err.message }));
      if (!silent) showToast({ message: err.message, duration: 7000 });
    } finally {
      running.current = false;
      quietUntil.current = Date.now() + QUIET_AFTER_SYNC_MS;
    }
  }, [showToast]);

  useEffect(() => {
    if (isDesktopApp()) return;
    const auto = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastAuto.current < AUTO_SYNC_GAP_MS) return;
      lastAuto.current = Date.now();
      syncNow({ silent: true });
    };
    auto();
    document.addEventListener('visibilitychange', auto);

    const periodic = setInterval(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      lastAuto.current = Date.now();
      syncNow({ silent: true });
    }, PERIODIC_MS);

    let editTimer = null;
    const unsubscribe = subscribe((scope) => {
      if (scope !== 'items' && scope !== 'history') return;
      if (running.current || Date.now() < quietUntil.current) return;
      clearTimeout(editTimer);
      editTimer = setTimeout(() => syncNow({ silent: true }), AFTER_EDIT_MS);
    });

    return () => {
      document.removeEventListener('visibilitychange', auto);
      clearInterval(periodic);
      clearTimeout(editTimer);
      unsubscribe();
    };
  }, [syncNow]);

  return { syncState: state, syncNow };
}
