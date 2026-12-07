import { useCallback, useEffect, useRef, useState } from 'react';
import { getPairedHost, syncWithPairedHost } from '../lib/sync';
import { httpTransport, initDesktopSync, isDesktopApp } from '../lib/platform';
import { enforceCoverLimit, retryCoverRequests } from '../lib/coverCache';

const AUTO_SYNC_GAP_MS = 60_000;

/**
 * Sync wiring for the whole app.
 * - Desktop: answer phones' sync requests and toast when one finishes.
 * - Phone/browser: sync with the paired computer on start, whenever the app
 *   comes back to the foreground (at most once a minute), and on demand.
 */
export function useSync({ showToast }) {
  const [state, setState] = useState({ running: false, lastSyncAt: null, lastResult: null, error: null });
  const running = useRef(false);
  const lastAuto = useRef(0);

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
      const result = await syncWithPairedHost(httpTransport);
      retryCoverRequests();
      enforceCoverLimit().catch((err) => console.error('Could not apply the cover limit:', err));
      setState({ running: false, lastSyncAt: new Date().toISOString(), lastResult: result, error: null });
      if (!silent) showToast({ message: `Synced with ${result.peer.name || 'your computer'} · ↑${result.sent} ↓${result.received}` });
    } catch (err) {
      setState((s) => ({ ...s, running: false, error: err.message }));
      if (!silent) showToast({ message: err.message, duration: 7000 });
    } finally {
      running.current = false;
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
    return () => document.removeEventListener('visibilitychange', auto);
  }, [syncNow]);

  return { syncState: state, syncNow };
}
