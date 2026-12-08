import { useEffect } from 'react';
import { checkAiring, getAiringSchedule } from '../lib/airing';
import { getAllItems } from '../lib/db';
import { scheduleReminders } from '../lib/episodeReminders';

/**
 * Checks AniList for new episodes when the app opens and when it comes back
 * to the foreground (airing.js spaces the checks out), tells you about new
 * episodes of shows you're watching, and refreshes the reminders.
 */
export function useAiring({ showToast }) {
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    const run = async () => {
      if (busy || document.visibilityState !== 'visible' || !navigator.onLine) return;
      busy = true;
      try {
        const result = await checkAiring({ signal: controller.signal });
        if (!result) return;
        const fresh = result.updated.filter(
          ({ item, before }) => item.status === 'watching' && (item.released || item.total || 0) > (before.current || 0)
        );
        if (fresh.length === 1) {
          showToast({ message: `New episode: ${fresh[0].item.title}` });
        } else if (fresh.length > 1) {
          showToast({ message: `New episodes of ${fresh.length} shows you're watching` });
        }
        await scheduleReminders(await getAllItems(), await getAiringSchedule());
      } catch (err) {
        if (err.name !== 'AbortError') console.warn('Could not check for new episodes:', err.message);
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
