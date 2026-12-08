// Android reminders when the next episode of a show you're watching airs.
// Scheduled on the phone (RemindersPlugin.java) from the airing times of the
// last AniList check (airing.js), so they arrive even while Ayame is closed.
// Off until turned on in Settings, which asks for Android's notification
// permission. They may arrive a few minutes late: exact alarms would need a
// special permission that Android asks for in its settings.

import { registerPlugin } from '@capacitor/core';
import { getMeta, setMeta } from './db';
import { isNativeApp } from './platform';

const Reminders = registerPlugin('Reminders');
const ENABLED_KEY = 'episodeReminders';
// A little after the broadcast time, when streams usually have it.
const DELAY_MS = 10 * 60 * 1000;

export const remindersAvailable = () => isNativeApp();

export async function getRemindersEnabled() {
  return remindersAvailable() && (await getMeta(ENABLED_KEY)) === true;
}

/** Turn reminders on (asking for permission) or off. Returns the new state. */
export async function setRemindersEnabled(on, items, schedule) {
  if (!remindersAvailable()) return false;
  if (on) {
    let { display } = await Reminders.checkPermission();
    if (display !== 'granted') ({ display } = await Reminders.requestPermission());
    if (display !== 'granted') {
      throw new Error('Notifications are blocked for Ayame. Allow them in Android settings, then try again.');
    }
  }
  await setMeta(ENABLED_KEY, on);
  await scheduleReminders(items, schedule);
  return on;
}

/** One reminder per show being watched whose next episode has a known time. */
export function plannedReminders(items, schedule, now = Date.now()) {
  const out = [];
  for (const item of items) {
    if (item.status !== 'watching' || !item.anilistId) continue;
    const next = schedule[item.anilistId];
    if (!next?.airingAt) continue;
    const at = next.airingAt * 1000 + DELAY_MS;
    if (at <= now) continue;
    out.push({
      id: item.anilistId, // one per show; AniList ids fit Android's 32-bit notification ids
      title: item.title,
      body: `Episode ${next.episode} is out`,
      at,
    });
  }
  return out;
}

/** Replace the scheduled reminders (none while they're turned off). */
export async function scheduleReminders(items, schedule) {
  if (!remindersAvailable()) return;
  const on = await getRemindersEnabled();
  await Reminders.schedule({ reminders: on ? plannedReminders(items, schedule) : [] });
}
