// The kinds of entries, and how each one counts progress.
//
// - Anime counts episodes, manga chapters.
// - Books count pages, chapters or volumes, chosen per book (`bookUnit`).
//   Books saved before that choice existed counted volumes.
// - Movies aren't counted: they're watched or not, maybe more than once
//   (`rewatches`), with a running time in minutes when it's known (`runtime`).
//
// There used to be a Magazine type too; those entries are now books that
// count chapters (migrateLegacyType).

export const MEDIA_TYPES = [
  { value: 'anime', label: 'Anime' },
  { value: 'manga', label: 'Manga' },
  { value: 'book', label: 'Book' },
  { value: 'movie', label: 'Movie' },
];

const TYPE_KEYS = MEDIA_TYPES.map((t) => t.value);

export const typeLabel = (type) => MEDIA_TYPES.find((t) => t.value === type)?.label || 'Anime';

export const isReadType = (type) => type === 'manga' || type === 'book';

export const isMovie = (item) => item?.type === 'movie';

export const BOOK_UNITS = [
  { value: 'pages', label: 'Pages', short: 'pg', long: 'pages' },
  { value: 'chapters', label: 'Chapters', short: 'ch', long: 'chapters' },
  { value: 'volumes', label: 'Volumes', short: 'vol', long: 'volumes' },
];

/** What a new book counts unless you pick something else. */
export const DEFAULT_BOOK_UNIT = 'pages';

/** What a book counts; books saved before the choice existed counted volumes. */
export const bookUnitOf = (item) =>
  BOOK_UNITS.some((u) => u.value === item?.bookUnit) ? item.bookUnit : 'volumes';

/** Short and long name of what an entry counts, e.g. { short: 'ep', long: 'episodes' }. */
export function unitsFor(item) {
  switch (item?.type) {
    case 'manga':
      return { short: 'ch', long: 'chapters' };
    case 'book': {
      const unit = BOOK_UNITS.find((u) => u.value === bookUnitOf(item));
      return { short: unit.short, long: unit.long };
    }
    case 'movie':
      return { short: '', long: '' };
    default:
      return { short: 'ep', long: 'episodes' };
  }
}

/** The statuses offered for a type: a movie is planned, watched or dropped. */
export const statusesFor = (type) =>
  type === 'movie' ? ['planned', 'completed', 'dropped'] : ['watching', 'planned', 'completed', 'on-hold', 'dropped'];

export function statusLabel(status, type) {
  const read = isReadType(type);
  switch (status) {
    case 'watching': return read ? 'Reading' : 'Watching';
    case 'planned': return read ? 'Plan to read' : 'Plan to watch';
    case 'completed': return type === 'movie' ? 'Watched' : 'Completed';
    case 'on-hold': return 'On hold';
    case 'dropped': return 'Dropped';
    default: return read ? 'Reading' : 'Watching';
  }
}

/** A known type for any stored value (Magazine and unknown values included). */
export const normalizeType = (type) => (type === 'magazine' ? 'book' : TYPE_KEYS.includes(type) ? type : 'anime');

/**
 * An entry saved the old way, brought up to date; null when nothing needs to
 * change. A Magazine becomes a book counting chapters. A movie "in progress"
 * or on hold (from before 0.5.0, an older device or an imported list) becomes
 * watched if all that's known of it was counted, else planned.
 */
export function migrateLegacyType(item) {
  if (item?.type === 'magazine') return { ...item, type: 'book', bookUnit: 'chapters' };
  if (isMovie(item) && (item.status === 'watching' || item.status === 'on-hold')) {
    const seen = item.current > 0 && !(item.total > item.current);
    return { ...item, status: seen ? 'completed' : 'planned' };
  }
  return null;
}

/** "2h 4m", "45m"; '' without a running time. */
export function formatRuntime(minutes) {
  const m = Math.round(Number(minutes) || 0);
  if (m <= 0) return '';
  const h = Math.floor(m / 60);
  return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
}

/** How many times a movie was watched: once when it's watched, plus rewatches. */
export const timesWatched = (item) =>
  item?.status === 'completed' ? 1 + Math.max(0, Math.floor(item.rewatches || 0)) : 0;

/** Minutes from a running-time field: a whole number up to a day, or null. */
export function parseRuntime(text) {
  const n = parseInt(text, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 24 * 60) : null;
}
