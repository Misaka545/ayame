// Derived statistics for the Stats tab. Pure functions of items + history.
import { computeStreak, dayKey } from './history';
import { MEDIA_TYPES, bookUnitOf, timesWatched } from './mediaTypes';

export const STATUS_ORDER = [
  { key: 'watching', label: 'In progress' },
  { key: 'planned', label: 'Planned' },
  { key: 'completed', label: 'Completed' },
  { key: 'on-hold', label: 'On hold' },
  { key: 'dropped', label: 'Dropped' },
];

export const TYPE_ORDER = MEDIA_TYPES.map(({ value, label }) => ({ key: value, label }));

const sum = (list, fn) => list.reduce((acc, x) => acc + (fn(x) || 0), 0);

export function summarize(items) {
  const byType = (t) => items.filter((i) => i.type === t);
  const rated = items.filter((i) => i.rating > 0);
  return {
    entries: items.length,
    completed: items.filter((i) => i.status === 'completed').length,
    episodes: sum(byType('anime'), (i) => i.current),
    chapters: sum(byType('manga'), (i) => i.current),
    // Books finished, and pages read in the books that count pages
    booksRead: byType('book').filter((i) => i.status === 'completed').length,
    pagesRead: sum(byType('book').filter((i) => bookUnitOf(i) === 'pages'), (i) => i.current),
    // Movies watched (each once), and the time spent on them, rewatches too
    moviesWatched: byType('movie').filter((i) => timesWatched(i) > 0).length,
    movieMinutes: sum(byType('movie'), (i) => (i.runtime > 0 ? i.runtime * timesWatched(i) : 0)),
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

// How much one step weighs in the heatmap, next to an episode or a chapter
// (1), so that a page doesn't count as much as an episode.
const STEP_WEIGHT = { ep: 1, ch: 1, pg: 1 / 20, vol: 8, movie: 4 };

const STEP_OF_BOOK = { pages: 'pg', chapters: 'ch', volumes: 'vol' };

// What a history record counted. Older book records don't say; those go by
// what the book counts now.
function stepKind(record, item) {
  if (record.type === 'movie') return 'movie';
  if (record.type === 'book' || record.type === 'magazine') {
    return STEP_OF_BOOK[record.unit || (item?.type === 'book' ? bookUnitOf(item) : 'chapters')];
  }
  return record.type === 'manga' ? 'ch' : 'ep';
}

/**
 * Forward progress per local day: Map(dayKey -> { units, counts, entries:Set }).
 * `units` is weighted (STEP_WEIGHT); `counts` is what was logged, by kind.
 */
export function dailyActivity(history, items = []) {
  const byId = new Map(items.map((i) => [String(i.id), i]));
  const days = new Map();
  for (const r of history) {
    const delta = r.to - r.from;
    if (delta <= 0) continue;
    const key = dayKey(r.at);
    const day = days.get(key) || { units: 0, counts: {}, entries: new Set() };
    const kind = stepKind(r, byId.get(String(r.itemId)));
    day.units += delta * STEP_WEIGHT[kind];
    day.counts[kind] = (day.counts[kind] || 0) + delta;
    day.entries.add(r.itemId);
    days.set(key, day);
  }
  return days;
}

/**
 * Calendar grid for the heatmap: `weeks` columns ending with the current week,
 * 7 rows (Mon..Sun). Future days are flagged so they can be left blank.
 */
export function activityGrid(history, items, weeks = 26, now = new Date()) {
  const days = dailyActivity(history, items);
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
      cells.push({ key, date, units, counts: info?.counts || {}, entries: info?.entries.size || 0, future: date > today });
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

// How an entry's progress is counted: anime in episodes, manga in chapters,
// books in their own unit. Movies aren't part of the pace.
const PACE_UNIT = { episodes: 'ep', chapters: 'ch', pages: 'pg', volumes: 'vol' };
const PACE_KINDS = Object.keys(PACE_UNIT);
const paceKind = (item) =>
  ({ anime: 'episodes', manga: 'chapters', book: bookUnitOf(item) })[item?.type];
const WEEK_FMT = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }) : null;

/** Monday 00:00 (local) of the week that `date` is in. */
function weekStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}

/**
 * Episodes, chapters, pages and volumes logged in each of the last `weeks` weeks (Monday to
 * Sunday), oldest first, the current week last.
 */
export function weeklyProgress(history, items, weeks = 12, now = new Date()) {
  const kindOf = new Map(items.map((i) => [String(i.id), paceKind(i)]));
  const first = weekStart(now);
  first.setDate(first.getDate() - (weeks - 1) * 7);
  const buckets = Array.from({ length: weeks }, (_, n) => {
    const start = new Date(first);
    start.setDate(first.getDate() + n * 7);
    return { key: dayKey(start), start, label: WEEK_FMT ? WEEK_FMT.format(start) : dayKey(start), episodes: 0, chapters: 0, pages: 0, volumes: 0 };
  });
  for (const r of history) {
    const delta = r.to - r.from;
    // A book record goes by what it counted then
    const kind = kindOf.get(String(r.itemId)) && (r.unit || kindOf.get(String(r.itemId)));
    if (!(delta > 0) || !kind) continue;
    const at = new Date(r.at);
    const index = Math.floor((weekStart(at) - first) / (7 * 24 * 60 * 60 * 1000) + 0.5); // DST-safe
    if (index >= 0 && index < weeks) buckets[index][kind] += delta;
  }
  return buckets;
}

/**
 * Average of each kind a week over the last `span` full weeks (the
 * current week isn't over, so it doesn't count), quiet weeks included.
 */
export function weeklyPace(weekly, span = 8) {
  const done = weekly.slice(0, -1).slice(-span);
  const avg = (kind) => (done.length ? done.reduce((a, w) => a + w[kind], 0) / done.length : 0);
  return { ...Object.fromEntries(PACE_KINDS.map((kind) => [kind, avg(kind)])), weeks: done.length };
}

/**
 * What's left of the entries in progress with a known end (their total, or
 * for airing shows what's out so far): per kind, and the closest to done
 * (weighed as in the heatmap: 40 pages are closer than 5 episodes).
 */
export function leftToFinish(items, limit = 4) {
  const kinds = Object.fromEntries(PACE_KINDS.map((kind) => [kind, { left: 0, entries: 0 }]));
  const open = [];
  for (const item of items) {
    const kind = paceKind(item);
    if (item.status !== 'watching' || !kind) continue;
    const end = item.total > 0 ? item.total : item.ongoing && item.released > 0 ? item.released : 0;
    const left = end - (item.current || 0);
    if (!(left > 0)) continue;
    kinds[kind].left += left;
    kinds[kind].entries += 1;
    open.push({ id: item.id, title: item.title, left, unit: PACE_UNIT[kind], airing: !(item.total > 0) });
  }
  const weight = (e) => e.left * STEP_WEIGHT[e.unit];
  open.sort((a, b) => weight(a) - weight(b) || a.title.localeCompare(b.title));
  return { ...kinds, closest: open.slice(0, limit) };
}

/** Weeks to get through `left` at `perWeek`, rounded up; null with no pace. */
export function weeksToFinish(left, perWeek) {
  if (!(left > 0)) return 0;
  if (!(perWeek > 0)) return null;
  return Math.ceil(left / perWeek);
}
