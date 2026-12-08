// Importing lists from MyAnimeList (XML export) and AniList (public user lists).
// Both produce "candidates": entry fields ready to become library items.
import { toEntryFields } from './anilist';
import { normalizeTags } from './tags';

// ---------- MyAnimeList ----------

const MAL_STATUS = {
  watching: 'watching',
  reading: 'watching',
  completed: 'completed',
  'on-hold': 'on-hold',
  dropped: 'dropped',
  'plan to watch': 'planned',
  'plan to read': 'planned',
};

/** Read a File as text, transparently un-gzipping MAL's .xml.gz exports. */
export async function readMaybeGzipped(file) {
  const isGzip = /\.gz$/i.test(file.name) || file.type === 'application/gzip' || file.type === 'application/x-gzip';
  if (!isGzip) return file.text();
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open .gz files. Unzip the file first and import the .xml inside.');
  }
  const stream = file.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

const text = (el, tag) => el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? '';
const int = (el, tag) => {
  const n = parseInt(text(el, tag), 10);
  return Number.isFinite(n) ? n : 0;
};

// MAL uses "0000-00-00" for unknown dates
function malDate(value) {
  if (!value || value.startsWith('0000')) return null;
  const [y, m, d] = value.split('-').map((n) => parseInt(n, 10));
  if (!y) return null;
  return new Date(y, (m || 1) - 1, d || 1, 12).toISOString();
}

// 10-point MAL score -> 0..5 stars (any non-zero score is at least 1 star)
const malStars = (score) => (score > 0 ? Math.max(1, Math.round(score / 2)) : 0);

/** Parse a MyAnimeList anime or manga list export. */
export function parseMalXml(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || !doc.getElementsByTagName('myanimelist').length) {
    throw new Error('This does not look like a MyAnimeList export (.xml or .xml.gz).');
  }

  const candidates = [];

  for (const el of doc.getElementsByTagName('anime')) {
    const total = int(el, 'series_episodes') || null;
    const seriesType = text(el, 'series_type').toLowerCase();
    candidates.push({
      title: text(el, 'series_title'),
      type: seriesType === 'movie' ? 'movie' : 'anime',
      mediaType: 'ANIME',
      malId: int(el, 'series_animedb_id') || null,
      current: int(el, 'my_watched_episodes'),
      total,
      status: MAL_STATUS[text(el, 'my_status').toLowerCase()] || 'planned',
      rating: malStars(int(el, 'my_score')),
      notes: text(el, 'my_comments'),
      tags: text(el, 'my_tags').split(','),
      startedAt: malDate(text(el, 'my_start_date')),
      completedAt: malDate(text(el, 'my_finish_date')),
    });
  }

  for (const el of doc.getElementsByTagName('manga')) {
    const chapters = int(el, 'manga_chapters') || null;
    candidates.push({
      title: text(el, 'manga_title'),
      type: 'manga',
      mediaType: 'MANGA',
      malId: int(el, 'manga_mangadb_id') || null,
      current: int(el, 'my_read_chapters'),
      total: chapters,
      status: MAL_STATUS[text(el, 'my_status').toLowerCase()] || 'planned',
      rating: malStars(int(el, 'my_score')),
      notes: text(el, 'my_comments'),
      tags: text(el, 'my_tags').split(','),
      startedAt: malDate(text(el, 'my_start_date')),
      completedAt: malDate(text(el, 'my_finish_date')),
    });
  }

  return candidates.filter((c) => c.title);
}

/** Fill in cover, English title, genres and AniList link from matched AniList media. */
export function enrichWithAniList(candidate, media) {
  if (!media) return candidate;
  const fields = toEntryFields(media);
  return {
    ...candidate,
    title: fields.title || candidate.title,
    alias: fields.alias && fields.alias !== fields.title ? fields.alias : candidate.title !== fields.title ? candidate.title : '',
    coverUrl: fields.coverUrl,
    total: candidate.total || fields.total,
    tags: [...(candidate.tags || []), ...fields.tags],
    anilistId: fields.anilistId,
    anilistUrl: fields.anilistUrl,
  };
}

// ---------- AniList ----------

const ANILIST_STATUS = {
  CURRENT: 'watching',
  REPEATING: 'watching',
  PLANNING: 'planned',
  COMPLETED: 'completed',
  PAUSED: 'on-hold',
  DROPPED: 'dropped',
};

function fuzzyDate(d) {
  if (!d?.year) return null;
  return new Date(d.year, (d.month || 1) - 1, d.day || 1, 12).toISOString();
}

/** Map AniList list entries (from fetchAniListUserLists) to candidates. */
export function fromAniListEntries(entries) {
  return entries.map((entry) => {
    const fields = toEntryFields(entry.media);
    // Novels are counted in volumes when AniList knows the volume count
    const countsVolumes = fields.type === 'book' && entry.media.volumes;
    return {
      ...fields,
      malId: entry.media.idMal || null,
      current: (countsVolumes ? entry.progressVolumes : entry.progress) || 0,
      status: ANILIST_STATUS[entry.status] || 'planned',
      rating: Math.min(5, Math.max(0, Math.round(entry.score || 0))),
      notes: entry.notes || '',
      startedAt: fuzzyDate(entry.startedAt),
      completedAt: fuzzyDate(entry.completedAt),
    };
  });
}

// ---------- merging into the library ----------

const titleKey = (type, title) => `${type}:${(title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')}`;

/**
 * Decide what importing `candidates` would do to the library.
 * Matches existing entries by AniList id, then MAL id, then type + title.
 * mode 'update': imported progress/status/rating win, your notes/tags are kept and merged.
 * mode 'skip':   existing entries are left untouched.
 */
export function planImport(existing, candidates, mode = 'update') {
  const byAnilist = new Map();
  const byMal = new Map();
  const byTitle = new Map();
  for (const item of existing) {
    if (item.anilistId) byAnilist.set(item.anilistId, item);
    if (item.malId) byMal.set(item.malId, item);
    byTitle.set(titleKey(item.type, item.title), item);
    if (item.alias) byTitle.set(titleKey(item.type, item.alias), item);
  }

  const now = Date.now();
  const added = [];
  const updated = [];
  const skipped = [];
  const claimed = new Set();

  candidates.forEach((c, index) => {
    const match =
      (c.anilistId && byAnilist.get(c.anilistId)) ||
      (c.malId && byMal.get(c.malId)) ||
      byTitle.get(titleKey(c.type, c.title)) ||
      (c.alias && byTitle.get(titleKey(c.type, c.alias)));

    const total = c.total || null;
    const current = total ? Math.min(c.current || 0, total) : c.current || 0;

    if (match && !claimed.has(match.id)) {
      claimed.add(match.id);
      if (mode === 'skip') {
        skipped.push(match);
        return;
      }
      updated.push({
        ...match,
        status: c.status,
        current,
        total: total || match.total || null,
        // Still airing: keep it followed (airing.js) unless a total is known
        ongoing: !(total || match.total) && !!(c.ongoing || match.ongoing),
        released: !(total || match.total) ? Math.max(c.released || 0, match.released || 0) || null : null,
        rating: c.rating || match.rating || 0,
        coverUrl: match.coverUrl || c.coverUrl || '',
        alias: match.alias || c.alias || '',
        notes: [match.notes, c.notes].filter(Boolean).filter((n, i, a) => a.indexOf(n) === i).join('\n\n'),
        tags: normalizeTags([...(match.tags || []), ...(c.tags || [])]),
        anilistId: match.anilistId || c.anilistId || undefined,
        anilistUrl: match.anilistUrl || c.anilistUrl || undefined,
        malId: match.malId || c.malId || undefined,
        startedAt: match.startedAt || c.startedAt || null,
        completedAt: c.status === 'completed' ? match.completedAt || c.completedAt || null : null,
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    added.push({
      id: now + index, // unique, and keeps the file's order for "Recently Added"
      title: c.title,
      alias: c.alias || '',
      type: c.type,
      status: c.status,
      current,
      total,
      ongoing: !total && !!c.ongoing,
      released: !total && c.ongoing ? c.released || null : null,
      rating: c.rating || 0,
      notes: c.notes || '',
      tags: normalizeTags(c.tags),
      coverUrl: c.coverUrl || '',
      ...(c.anilistId ? { anilistId: c.anilistId, anilistUrl: c.anilistUrl } : {}),
      ...(c.malId ? { malId: c.malId } : {}),
      startedAt: c.startedAt || null,
      completedAt: c.status === 'completed' ? c.completedAt || null : null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });

  return { added, updated, skipped, toWrite: [...added, ...updated] };
}
