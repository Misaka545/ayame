// Derived statistics for the Stats tab. Pure functions of items + history.
import { computeStreak, dayKey } from './history';

export const STATUS_ORDER = [
  { key: 'watching', label: 'In progress' },
  { key: 'planned', label: 'Planned' },
  { key: 'completed', label: 'Completed' },
  { key: 'on-hold', label: 'On hold' },
  { key: 'dropped', label: 'Dropped' },
];

export const TYPE_ORDER = [
  { key: 'anime', label: 'Anime' },
  { key: 'manga', label: 'Manga' },
  { key: 'movie', label: 'Movie' },
  { key: 'book', label: 'Book' },
  { key: 'magazine', label: 'Magazine' },
];

const sum = (list, fn) => list.reduce((acc, x) => acc + (fn(x) || 0), 0);

export function summarize(items) {
  const byType = (t) => items.filter((i) => i.type === t);
  const rated = items.filter((i) => i.rating > 0);
  return {
    entries: items.length,
    completed: items.filter((i) => i.status === 'completed').length,
    episodes: sum(byType('anime'), (i) => i.current),
    chapters: sum(byType('manga'), (i) => i.current),
    moviesWatched: byType('movie').filter((i) => i.status === 'completed' || i.current > 0).length,
    averageRating: rated.length ? sum(rated, (i) => i.rating) / rated.length : null,
    ratedCount: rated.length,
  };
}

export function countBy(items, order, field) {
  return order.map(({ key, label }) => ({
    key,
    label,
    value: items.filter((i) => i[field] === key).length,
  }));
}

export function ratingDistribution(items) {
  const rows = [5, 4, 3, 2, 1].map((stars) => ({
    key: String(stars),
    label: '★'.repeat(stars),
    value: items.filter((i) => i.rating === stars).length,
  }));
  rows.push({ key: '0', label: 'Unrated', value: items.filter((i) => !i.rating).length });
  return rows;
}

const MONTH_FMT = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en', { month: 'short' }) : null;

/** Completions per calendar month for the last `months` months (oldest first). */
export function completionsByMonth(items, months = 12, now = new Date()) {
  const buckets = [];
  for (let k = months - 1; k >= 0; k--) {
    const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
    buckets.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: MONTH_FMT ? MONTH_FMT.format(d) : String(d.getMonth() + 1),
      year: d.getFullYear(),
      titles: [],
    });
  }
  const index = new Map(buckets.map((b) => [b.key, b]));
  for (const item of items) {
    if (item.status !== 'completed' || !item.completedAt) continue;
    const d = new Date(item.completedAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    index.get(key)?.titles.push(item.title);
  }
  return buckets.map((b) => ({ ...b, value: b.titles.length }));
}

/** Forward progress per local day: Map(dayKey -> { units, entries:Set }) */
export function dailyActivity(history) {
  const days = new Map();
  for (const r of history) {
    const delta = r.to - r.from;
    if (delta <= 0) continue;
    const key = dayKey(r.at);
    const day = days.get(key) || { units: 0, entries: new Set() };
    day.units += delta;
    day.entries.add(r.itemId);
    days.set(key, day);
  }
  return days;
}

/**
 * Calendar grid for the heatmap: `weeks` columns ending with the current week,
 * 7 rows (Mon..Sun). Future days are flagged so they can be left blank.
 */
export function activityGrid(history, weeks = 26, now = new Date()) {
  const days = dailyActivity(history);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const mondayOffset = (today.getDay() + 6) % 7; // 0 = Monday
  const start = new Date(today);
  start.setDate(today.getDate() - mondayOffset - (weeks - 1) * 7);

  const columns = [];
  let max = 0;
  for (let w = 0; w < weeks; w++) {
    const cells = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start);
      date.setDate(start.getDate() + w * 7 + d);
      const key = dayKey(date);
      const info = days.get(key);
      const units = info?.units || 0;
      max = Math.max(max, units);
      cells.push({ key, date, units, entries: info?.entries.size || 0, future: date > today });
    }
    columns.push(cells);
  }
  return { columns, max, activeDays: [...days.keys()].length };
}

/** Longest run of consecutive active days ever recorded. */
export function longestStreak(history) {
  const keys = [...dailyActivity(history).keys()].sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const key of keys) {
    const d = new Date(`${key}T00:00:00`);
    if (prev) {
      const next = new Date(prev);
      next.setDate(prev.getDate() + 1);
      run = dayKey(next) === key ? run + 1 : 1;
    } else {
      run = 1;
    }
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

export function streakSummary(history) {
  return { ...computeStreak(history), longest: longestStreak(history) };
}

// ---- pace: progress per week, and what's left of the entries in progress ----

// How progress is counted for each type: anime and films in episodes, manga
// in chapters; books and magazines aren't part of the pace.
const PACE_KIND = { anime: 'episodes', movie: 'episodes', manga: 'chapters' };
const PACE_UNIT = { episodes: 'ep', chapters: 'ch' };
const WEEK_FMT = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }) : null;

/** Monday 00:00 (local) of the week that `date` is in. */
function weekStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/**
 * Episodes and chapters logged in each of the last `weeks` weeks (Monday to
 * Sunday), oldest first, the current week last.
 */
export function weeklyProgress(history, items, weeks = 12, now = new Date()) {
  const kindOf = new Map(items.map((i) => [String(i.id), PACE_KIND[i.type]]));
  const first = weekStart(now);
  first.setDate(first.getDate() - (weeks - 1) * 7);
  const buckets = Array.from({ length: weeks }, (_, n) => {
    const start = new Date(first);
    start.setDate(first.getDate() + n * 7);
    return { key: dayKey(start), start, label: WEEK_FMT ? WEEK_FMT.format(start) : dayKey(start), episodes: 0, chapters: 0 };
  });
  for (const r of history) {
    const delta = r.to - r.from;
    const kind = kindOf.get(String(r.itemId));
    if (!(delta > 0) || !kind) continue;
    const at = new Date(r.at);
    const index = Math.floor((weekStart(at) - first) / (7 * 24 * 60 * 60 * 1000) + 0.5); // DST-safe
    if (index >= 0 && index < weeks) buckets[index][kind] += delta;
  }
  return buckets.map((b) => ({ ...b, total: b.episodes + b.chapters }));
}

/**
 * Average episodes and chapters a week over the last `span` full weeks (the
 * current week isn't over, so it doesn't count), quiet weeks included.
 */
export function weeklyPace(weekly, span = 8) {
  const done = weekly.slice(0, -1).slice(-span);
  const avg = (kind) => (done.length ? done.reduce((a, w) => a + w[kind], 0) / done.length : 0);
  return { episodes: avg('episodes'), chapters: avg('chapters'), weeks: done.length };
}

/**
 * What's left of the entries in progress with a known end (their total, or
 * for airing shows what's out so far): per kind, and the closest to done.
 */
export function leftToFinish(items, limit = 4) {
  const kinds = { episodes: { left: 0, entries: 0 }, chapters: { left: 0, entries: 0 } };
  const open = [];
  for (const item of items) {
    const kind = PACE_KIND[item.type];
    if (item.status !== 'watching' || !kind) continue;
    const end = item.total > 0 ? item.total : item.ongoing && item.released > 0 ? item.released : 0;
    const left = end - (item.current || 0);
    if (!(left > 0)) continue;
    kinds[kind].left += left;
    kinds[kind].entries += 1;
    open.push({ id: item.id, title: item.title, left, unit: PACE_UNIT[kind], airing: !(item.total > 0) });
  }
  open.sort((a, b) => a.left - b.left || a.title.localeCompare(b.title));
  return { ...kinds, closest: open.slice(0, limit) };
}

/** Weeks to get through `left` at `perWeek`, rounded up; null with no pace. */
export function weeksToFinish(left, perWeek) {
  if (!(left > 0)) return 0;
  if (!(perWeek > 0)) return null;
  return Math.ceil(left / perWeek);
}
