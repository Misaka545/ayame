// The Android home-screen widget (AyameWidget.java): the entries in progress,
// most recently updated first, with a +1 button each. The widget can't reach
// the library, so it gets a copy of this list, and +1 taps made there come
// back as steps to apply when the app opens.
import { registerPlugin } from '@capacitor/core';
import { isNativeApp } from './platform';
import { isMovie, unitsFor } from './mediaTypes';
import { coverKey, widgetCover } from './widgetCovers';

const HomeWidget = registerPlugin('HomeWidget');
const ROWS = 4;

/** What the widget shows, from the library. */
export function widgetEntries(items) {
  return items
    // Movies have nothing to count up
    .filter((i) => i.status === 'watching' && !isMovie(i))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, ROWS)
    .map((i) => ({
      id: String(i.id),
      title: i.title,
      current: i.current || 0,
      total: i.total > 0 ? i.total : 0,
      released: !(i.total > 0) && i.ongoing && i.released > 0 ? i.released : 0,
      unit: unitsFor(i).short,
      cover: coverKey(i),
    }));
}

/**
 * An entry after `n` taps of +1 on the widget: capped at its total, and a
 * count past "out so far" means more has come out.
 */
export function applyWidgetSteps(item, n) {
  const next = (item.current || 0) + n;
  const current = item.total > 0 ? Math.min(next, item.total) : next;
  if (current === (item.current || 0)) return null;
  const released = item.ongoing && item.released > 0 && current > item.released ? current : item.released;
  return { ...item, current, ...(item.ongoing && item.released > 0 ? { released } : {}) };
}

let lastSent = '';
const sentCovers = new Map(); // entry id -> cover key the widget has

export async function updateHomeWidget(items) {
  if (!isNativeApp()) return;
  const entries = widgetEntries(items);
  const key = JSON.stringify(entries);
  if (key === lastSent) return;
  lastSent = key;
  // Only covers the widget doesn't have yet; the rest stay as they are
  const covers = {};
  for (const entry of entries) {
    if (sentCovers.get(entry.id) === entry.cover) continue;
    const item = items.find((i) => String(i.id) === entry.id);
    covers[entry.id] = item ? await widgetCover(item) : '';
  }
  await HomeWidget.update({ entries, covers });
  for (const id of sentCovers.keys()) {
    if (!entries.some((e) => e.id === id)) sentCovers.delete(id);
  }
  for (const entry of entries) sentCovers.set(entry.id, entry.cover);
}

/** +1 taps made on the widget since last asked: [[id, n]]. */
export async function takeWidgetSteps() {
  if (!isNativeApp()) return [];
  const { steps } = await HomeWidget.takePending();
  return Object.entries(steps || {}).filter(([, n]) => Number.isInteger(n) && n > 0);
}
