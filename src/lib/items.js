// Pure helpers for tracker entries: validation, timestamps, filtering, sorting.
import { hasTag, normalizeTags } from './tags';
import { MEDIA_TYPES, migrateLegacyType, normalizeType } from './mediaTypes';

export const VALID_STATUSES = ['watching', 'planned', 'completed', 'on-hold', 'dropped'];

// Library filter chips. Choices within a group are OR'd; groups are AND'd
// (e.g. Anime + Manga + Active = in-progress anime or manga).
export const STATUS_FILTERS = [
  { key: 'watching', label: 'Active' },
  { key: 'planned', label: 'Planned' },
  { key: 'completed', label: 'Finished' },
  { key: 'on-hold', label: 'On Hold' },
  { key: 'dropped', label: 'Dropped' },
];

export const TYPE_FILTERS = MEDIA_TYPES.map(({ value, label }) => ({ key: value, label }));

/**
 * How to show an entry's progress:
 * - a final total ("7 / 12"),
 * - still releasing with a count out so far ("58 / 120+"), or
 * - no count at all ("58"), possibly still releasing.
 */
export function progressInfo(item) {
  const total = item.total > 0 ? item.total : null;
  const ongoing = !total && !!item.ongoing;
  const released = ongoing && item.released > 0 ? item.released : null;
  const denom = total || released;
  const current = item.current || 0;
  return {
    total,
    ongoing,
    released,
    denom,
    pct: denom ? Math.min(100, (current / denom) * 100) : null,
    caughtUp: !!released && current >= released,
    behind: released ? Math.max(0, released - current) : null,
  };
}

/** Turn the length field's strings into the stored shape. */
export function parseLength({ ongoing, total, released }) {
  const n = (v) => {
    const x = parseInt(v, 10);
    return Number.isFinite(x) && x > 0 ? x : null;
  };
  return ongoing
    ? { total: null, ongoing: true, released: n(released) }
    : { total: n(total), ongoing: false, released: null };
}

export const DEFAULT_LIBRARY_VIEW = { statuses: [], types: [], tags: [], search: '', sortBy: 'newest' };

export const hasActiveFilters = (view) =>
  view.statuses.length > 0 || view.types.length > 0 || view.tags.length > 0;

export const SORT_OPTIONS = [
  { value: 'newest', label: 'Recently Added' },
  { value: 'updated', label: 'Recently Updated' },
  { value: 'oldest', label: 'Oldest First' },
  { value: 'title', label: 'Alphabetical' },
  { value: 'progress', label: 'Highest Progress' },
  { value: 'rating', label: 'Top Rated' },
];

function toPositiveInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Validate and normalise one imported entry; returns null if unusable.
export function sanitizeImportedItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;
  // A backup is a snapshot of entries, not sync state: a stray deletedAt would
  // import the entry as already deleted, and the rest belong to this device.
  const { deletedAt: _d, changedAt: _c, receivedFrom: _f, ...fields } = raw;
  raw = migrateLegacyType(fields) || fields;

  // Ids are creation timestamps ("Recently Added" sorts by them); keep a
  // backup's own ids so re-importing replaces instead of duplicating.
  // Older backups may carry string ids, which are kept as they are.
  let id = typeof raw.id === 'string' && /^\d{1,15}$/.test(raw.id) ? Number(raw.id) : raw.id;
  const usable =
    (Number.isSafeInteger(id) && id > 0) ||
    (typeof id === 'string' && id.length > 0 && id.length <= 200 && !id.includes('/'));
  if (!usable) id = Date.now() + Math.floor(Math.random() * 1e6);

  const total = toPositiveInt(raw.total);
  let current = parseInt(raw.current, 10);
  if (!Number.isFinite(current) || current < 0) current = 0;
  if (total && current > total) current = total;

  const rating = Math.min(5, Math.max(0, parseInt(raw.rating, 10) || 0));

  return {
    ...raw,
    id,
    title: raw.title.trim(),
    alias: typeof raw.alias === 'string' ? raw.alias.trim() : '',
    type: normalizeType(raw.type),
    status: VALID_STATUSES.includes(raw.status) ? raw.status : 'planned',
    current,
    total,
    rating,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    tags: normalizeTags(raw.tags),
    ongoing: !total && raw.ongoing === true,
    released: !total && raw.ongoing === true ? toPositiveInt(raw.released) : null,
  };
}

/**
 * Prepare an entry for saving: auto-complete when progress reaches the total,
 * and record when it was started/completed (used by stats and history later).
 * `prev` is the stored version, or null for a new entry.
 */
export function prepareItemForSave(next, prev) {
  const now = new Date().toISOString();
  const item = { ...next, updatedAt: now };

  if (item.total && item.current >= item.total && item.status === 'watching') {
    item.status = 'completed';
  }

  const startedNow =
    (item.status === 'watching' && prev?.status !== 'watching') ||
    ((item.current || 0) > 0 && !(prev?.current > 0));
  if (startedNow && !item.startedAt) item.startedAt = now;

  if (item.status === 'completed') {
    // Stamp only the transition, so editing an old completed entry (e.g. its
    // rating) doesn't move it into the current month's stats.
    if (prev?.status !== 'completed') {
      item.completedAt = now;
      if (!item.startedAt) item.startedAt = now;
    }
  } else if (item.completedAt) {
    // Re-opened entries no longer count as completed
    item.completedAt = null;
  }

  return item;
}

// Number of entries behind each filter chip (status and type keys don't overlap)
export function countByFilter(items) {
  const counts = { all: items.length };
  for (const i of items) {
    if (i.status) counts[i.status] = (counts[i.status] || 0) + 1;
    if (i.type) counts[i.type] = (counts[i.type] || 0) + 1;
  }
  return counts;
}

// Creation order: ids are creation timestamps, except entries restored from
// old backups with string ids, which fall back to createdAt.
const addedAt = (item) =>
  typeof item.id === 'number' ? item.id : Date.parse(item.createdAt || item.updatedAt || '') || 0;

const SORTERS = {
  newest: (a, b) => addedAt(b) - addedAt(a),
  oldest: (a, b) => addedAt(a) - addedAt(b),
  updated: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  title: (a, b) => (a.title || '').localeCompare(b.title || ''),
  progress: (a, b) => {
    const pa = progressInfo(a).pct ?? 0;
    const pb = progressInfo(b).pct ?? 0;
    if (pb !== pa) return pb - pa;
    return (b.current || 0) - (a.current || 0);
  },
  rating: (a, b) => (b.rating || 0) - (a.rating || 0),
};

/** Entries matching the filters and search, in library order. */
export function filterItems(items, { statuses = [], types = [], tags = [], search = '' }) {
  let result = items;

  if (statuses.length) result = result.filter((i) => statuses.includes(i.status));
  if (types.length) result = result.filter((i) => types.includes(i.type));
  // Tags: entry must have at least one of the chosen tags
  if (tags.length) result = result.filter((i) => tags.some((t) => hasTag(i, t)));

  const q = search.trim().toLowerCase();
  if (q) {
    result = result.filter(
      (i) =>
        (i.title || '').toLowerCase().includes(q) ||
        (i.alias && i.alias.toLowerCase().includes(q)) ||
        (i.author && i.author.toLowerCase().includes(q)) ||
        (i.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  }

  return result;
}

export function filterAndSortItems(items, view) {
  const result = filterItems(items, view);
  return [...result].sort(SORTERS[view.sortBy] || SORTERS.newest);
}

// Deterministic hash so a recommendation set stays stable between renders
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Stable pseudo-random subset of items; changes only with the seed or the item set.
export function pickRecommendations(items, seed, count = 10) {
  return items
    .map((item) => ({ item, score: hashString(`${seed}:${item.id}`) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, count)
    .map(({ item }) => item);
}
