import { useEffect } from 'react';
import { checkForUpdate, getUpdateState, installUpdate, markUpdateNotified, newerRelease } from '../lib/updates';
import { openExternal } from '../lib/platform';

/**
 * Checks for a newer Ayame when the app opens and comes back to the
 * foreground (updates.js keeps it to once a day), and says so once per
 * version with a button that downloads and installs it. Settings › About shows it too.
 */
export function useUpdateCheck({ showToast }) {
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    const run = async () => {
      if (busy || document.visibilityState !== 'visible' || !navigator.onLine) return;
      busy = true;
      try {
        await checkForUpdate({ signal: controller.signal });
        const state = await getUpdateState();
        const release = newerRelease(state);
        if (release && state.notified !== release.version) {
          await markUpdateNotified(release.version);
          showToast({
            message: `Ayame ${release.version} is out`,
            actionLabel: 'Update',
            onAction: () => {
              showToast({ message: `Downloading Ayame ${release.version}…`, duration: 8000 });
              installUpdate(release.version).catch((err) => {
                showToast({
                  message: err.needsPermission ? 'Allow Ayame to install updates, then try again' : 'Couldn’t update Ayame',
                  actionLabel: 'Release page',
                  onAction: () => openExternal(release.url),
                  duration: 10000,
                });
              });
            },
            duration: 10000,
          });
        }
      } catch (err) {
        if (err.name !== 'AbortError' && !err.busy) console.warn('Could not check for updates:', err.message);
      } finally {
        busy = false;
      }
    };
    run();
    document.addEventListener('visibilitychange', run);
    return () => {
      controller.abort();
      document.removeEventListener('visibilitychange', run);
    };
  }, [showToast]);
}
