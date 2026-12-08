import { useEffect, useState } from 'react';
import { checkAiring, getAiringSchedule } from '../lib/airing';
import { getAllItems, getMeta } from '../lib/db';
import { getRemindersEnabled, remindersAvailable, setRemindersEnabled } from '../lib/episodeReminders';
import { formatRelativeTime } from '../lib/history';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Settings: new episodes from AniList's airing schedule, and (Android)
 * reminders when they air.
 */
export default function EpisodesPanel({ alert }) {
  const [checkedAt, setCheckedAt] = useState(null);
  const [checking, setChecking] = useState(false);
  const [reminders, setReminders] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getMeta('airingCheckedAt').then(setCheckedAt);
    getRemindersEnabled().then(setReminders);
  }, []);

  const checkNow = async () => {
    setChecking(true);
    try {
      const result = await checkAiring({ force: true });
      setCheckedAt(new Date().toISOString());
      if (!result.checked) {
        alert('Add a show from AniList search (or import your AniList list) and it will be followed here.', 'No airing shows yet');
      } else if (result.updated.length) {
        alert(`${plural(result.updated.length, 'show was', 'shows were')} updated.`, 'Episode counts updated', { tone: 'success' });
      } else {
        alert(`${plural(result.checked, 'show is', 'shows are')} up to date.`, 'Nothing new');
      }
    } catch (err) {
      alert(err.message, 'Couldn’t check AniList', { tone: 'error' });
    } finally {
      setChecking(false);
    }
  };

  const toggleReminders = async () => {
    setSaving(true);
    try {
      setReminders(await setRemindersEnabled(!reminders, await getAllItems(), await getAiringSchedule()));
    } catch (err) {
      alert(err.message, 'Reminders are off', { tone: 'warning' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="setting-item">
        <div className="setting-info">
          <span className="setting-title">Episodes out so far</span>
          <span className="setting-desc">
            Updated from AniList for airing shows you added from search or imported
            {checkedAt ? ` · checked ${formatRelativeTime(checkedAt)}` : ''}
          </span>
        </div>
        <div className="setting-control">
          <button className="settings-btn" onClick={checkNow} disabled={checking}>
            {checking ? 'Checking…' : 'Check now'}
          </button>
        </div>
      </div>
      {remindersAvailable() && (
        <div className="setting-item">
          <div className="setting-info">
            <span className="setting-title">New episode reminders</span>
            <span className="setting-desc">A notification when the next episode of a show you’re watching airs</span>
          </div>
          <div className="setting-control">
            <button
              className="settings-btn"
              role="switch"
              aria-checked={reminders}
              onClick={toggleReminders}
              disabled={saving}
            >
              {reminders ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
