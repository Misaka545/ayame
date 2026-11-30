// Free-form tags on entries (e.g. "Isekai", "Rewatch", genres from AniList).
// Stored as display strings; compared case-insensitively.

export const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 30;

export function normalizeTag(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_TAG_LENGTH);
}

export const tagKey = (tag) => tag.toLowerCase();

/** Clean a tag list: trim, drop empties and case-insensitive duplicates, cap length. */
export function normalizeTags(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const tag = normalizeTag(raw);
    if (!tag || seen.has(tagKey(tag))) continue;
    seen.add(tagKey(tag));
    out.push(tag);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

export function hasTag(item, tag) {
  const key = tagKey(tag);
  return (item.tags || []).some((t) => tagKey(t) === key);
}

/** Every tag in the library with how many entries use it, most used first. */
export function collectTags(items) {
  const counts = new Map(); // key -> { tag, count }
  for (const item of items) {
    for (const tag of item.tags || []) {
      const key = tagKey(tag);
      const entry = counts.get(key);
      if (entry) entry.count += 1;
      else counts.set(key, { tag, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
