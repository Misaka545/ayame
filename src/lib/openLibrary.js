// Book search on Open Library, the Internet Archive's public catalogue (no
// key or account needed). Docs: https://openlibrary.org/dev/docs/api/search

const SITE = 'https://openlibrary.org';
const COVERS = 'https://covers.openlibrary.org/b/id/';
// `editions` gives the edition that fits the search best, so a book searched
// by its translated title comes back under that title.
const FIELDS = [
  'key', 'title', 'author_name', 'cover_i', 'number_of_pages_median', 'first_publish_year',
  'editions', 'editions.title', 'editions.cover_i',
].join(',');

const cache = new Map();

/** The same Open Library cover as 'S', 'M' (180 px wide) or 'L'; other addresses unchanged. */
export function openLibraryCoverSize(url, size) {
  return typeof url === 'string' && url.startsWith(COVERS) ? url.replace(/-[SML](\.jpg)/, `-${size}$1`) : url;
}

/** An Open Library search result as this app's entry fields. */
export function bookToEntryFields(doc) {
  const edition = doc.editions?.docs?.[0];
  const original = (doc.title || '').trim();
  const title = (edition?.title || original).trim();
  const cover = [edition?.cover_i, doc.cover_i].find((id) => id > 0);
  const pages = doc.number_of_pages_median > 0 ? Math.round(doc.number_of_pages_median) : null;
  return {
    title,
    alias: original.toLowerCase() === title.toLowerCase() ? '' : original,
    type: 'book',
    bookUnit: 'pages',
    author: (doc.author_name || []).slice(0, 2).join(', '),
    total: pages,
    ongoing: false,
    released: null,
    coverUrl: cover ? `${COVERS}${cover}-L.jpg` : '',
    tags: [], // its subjects are too many and too loose to be useful as tags
    openLibraryUrl: `${SITE}${doc.key}`,
  };
}

/** Short description line for a result, e.g. "Frank Herbert · 1965 · 604 pages". */
export function describeBook(doc) {
  const pages = Math.round(doc.number_of_pages_median || 0);
  return [
    (doc.author_name || []).slice(0, 2).join(', '),
    doc.first_publish_year,
    pages > 0 ? `${pages} page${pages === 1 ? '' : 's'}` : null,
  ].filter(Boolean).join(' · ');
}

export async function searchBooks(search, { signal, limit = 8 } = {}) {
  const query = search.trim();
  if (query.length < 2) return [];
  const key = query.toLowerCase();
  if (cache.has(key)) return cache.get(key);

  let response;
  try {
    response = await fetch(`${SITE}/search.json?${new URLSearchParams({ q: query, limit, fields: FIELDS })}`, { signal });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Could not reach Open Library. Check your connection.');
  }
  if (response.status === 429) throw new Error('Open Library is busy. Wait a minute and try again.');
  if (!response.ok) throw new Error(`Open Library search failed (${response.status}).`);
  const json = await response.json().catch(() => null);
  if (!Array.isArray(json?.docs)) throw new Error('Open Library sent an answer Ayame could not read.');

  const results = json.docs.filter((d) => /^\/works\/\w+$/.test(d?.key || '') && d.title);
  cache.set(key, results);
  if (cache.size > 200) cache.delete(cache.keys().next().value); // oldest first
  return results;
}
