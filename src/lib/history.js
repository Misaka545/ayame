// Progress history: one record per burst of episode/chapter changes.
// Record shape: { id, itemId, title, type, from, to, at, unit?, viewing? }
// - unit: what a book counted at the time (pages, chapters or volumes)
// - viewing: a movie was watched; from/to are how often it had been, and `at`
//   is when. One record per viewing, so each keeps its own date.
import { bookUnitOf, isMovie, timesWatched } from './mediaTypes';

// Changes to the same entry within this window extend the last record
// instead of creating a new one (e.g. bingeing 3 episodes = one record).
const MERGE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Work out how a progress change should be written to history.
 * Returns { put } (record to write), { remove } (record id to delete when a
 * change cancels itself out), or null when progress didn't change.
 */
export function planProgressRecord(prev, next, lastRecord, now = Date.now()) {
  const from = prev?.current || 0;
  const to = next.current || 0;
  if (from === to) return null;

  const unit = next.type === 'book' ? bookUnitOf(next) : undefined;
  const canMerge =
    lastRecord &&
    lastRecord.to === from &&
    (!unit || !lastRecord.unit || lastRecord.unit === unit) &&
    now - new Date(lastRecord.at).getTime() < MERGE_WINDOW_MS;

  if (canMerge) {
    if (lastRecord.from === to) return { remove: lastRecord.id };
    return { put: { ...lastRecord, to, at: new Date(now).toISOString(), title: next.title } };
  }

  return {
    put: { itemId: next.id, title: next.title, type: next.type, from, to, at: new Date(now).toISOString(), ...(unit ? { unit } : {}) },
  };
}

/**
 * The same for a movie, which is watched rather than counted: { put: [records],
 * remove: [ids] }. Watching it (again) adds a viewing; taking one back removes
 * the latest, however long ago it was. An entry just turned into a movie logs
 * nothing: when it was watched isn't known.
 */
export function planViewingRecords(prev, next, records, now = Date.now()) {
  const plan = { put: [], remove: [] };
  if (!isMovie(prev) || !isMovie(next)) return plan;
  const from = timesWatched(prev);
  const to = timesWatched(next);
  if (to > from) {
    plan.put.push({
      itemId: next.id, title: next.title, type: 'movie', from, to, at: new Date(now).toISOString(), viewing: true,
    });
  } else if (to < from) {
    plan.remove = records.filter((r) => r.viewing && r.to > to).map((r) => r.id);
  }
  return plan;
}

export function latestRecord(records) {
  let latest = null;
  for (const r of records) if (!latest || r.at > latest.at) latest = r;
  return latest;
}

// Local calendar day key, e.g. "2026-11-28"
export function dayKey(date) {
  const d = new Date(date);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * Consecutive days (ending today, or yesterday if nothing logged yet today)
 * with at least one forward progress record.
 */
export function computeStreak(records, now = new Date()) {
  const days = new Set(records.filter((r) => r.to > r.from).map((r) => dayKey(r.at)));
  if (days.size === 0) return { count: 0, activeToday: false };

  const cursor = new Date(now);
  const activeToday = days.has(dayKey(cursor));
  if (!activeToday) cursor.setDate(cursor.getDate() - 1);

  let count = 0;
  while (days.has(dayKey(cursor))) {
    count += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { count, activeToday };
}

const rtf = typeof Intl !== 'undefined' && Intl.RelativeTimeFormat
  ? new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  : null;

export function formatRelativeTime(iso, now = Date.now()) {
  const diffSec = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(diffSec);
  if (!rtf) return new Date(iso).toLocaleString();
  if (abs < 60) return rtf.format(diffSec, 'second');
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), 'day');
  return new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}
