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
