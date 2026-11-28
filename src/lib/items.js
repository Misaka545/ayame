// Pure helpers for tracker entries: validation, timestamps, filtering, sorting.

export const VALID_STATUSES = ['watching', 'planned', 'completed', 'on-hold', 'dropped'];

export const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'watching', label: 'Active' },
  { key: 'completed', label: 'Finished' },
  { key: 'anime', label: 'Anime' },
  { key: 'manga', label: 'Manga' },
  { key: 'movie', label: 'Movie' },
  { key: 'magazine', label: 'Magazine' },
  { key: 'book', label: 'Book' },
];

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
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;

  let id = raw.id ?? Date.now() + Math.floor(Math.random() * 1e6);
  if (String(id).includes('/')) id = Date.now() + Math.floor(Math.random() * 1e6);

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
    type: typeof raw.type === 'string' && raw.type ? raw.type : 'anime',
    status: VALID_STATUSES.includes(raw.status) ? raw.status : 'planned',
    current,
    total,
    rating,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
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

// Number of entries behind each filter tab
export function countByFilter(items) {
  const counts = { all: items.length };
  for (const i of items) {
    if (i.status === 'watching') counts.watching = (counts.watching || 0) + 1;
    if (i.status === 'completed') counts.completed = (counts.completed || 0) + 1;
    if (i.type) counts[i.type] = (counts[i.type] || 0) + 1;
  }
  return counts;
}

const SORTERS = {
  newest: (a, b) => b.id - a.id,
  oldest: (a, b) => a.id - b.id,
  updated: (a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''),
  title: (a, b) => (a.title || '').localeCompare(b.title || ''),
  progress: (a, b) => {
    const pa = a.total ? a.current / a.total : 0;
    const pb = b.total ? b.current / b.total : 0;
    if (pb !== pa) return pb - pa;
    return (b.current || 0) - (a.current || 0);
  },
  rating: (a, b) => (b.rating || 0) - (a.rating || 0),
};

export function filterAndSortItems(items, { filter, search, sortBy }) {
  let result = items;

  if (filter === 'watching' || filter === 'completed') {
    result = result.filter((i) => i.status === filter);
  } else if (filter !== 'all') {
    result = result.filter((i) => i.type === filter);
  }

  const q = search.trim().toLowerCase();
  if (q) {
    result = result.filter(
      (i) => (i.title || '').toLowerCase().includes(q) || (i.alias && i.alias.toLowerCase().includes(q))
    );
  }

  return [...result].sort(SORTERS[sortBy] || SORTERS.newest);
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
