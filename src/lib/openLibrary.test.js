import { afterEach, expect, it, vi } from 'vitest';
import { bookToEntryFields, describeBook, openLibraryCoverSize, searchBooks } from './openLibrary';

const doc = {
  key: '/works/OL2625457W',
  title: 'ノルウェイの森',
  author_name: ['村上春樹'],
  cover_i: 1,
  number_of_pages_median: 390,
  first_publish_year: 1987,
  editions: { docs: [{ title: 'Norwegian Wood', cover_i: 6391163 }] },
};

afterEach(() => vi.unstubAllGlobals());

it('takes the matching edition, and keeps the original title as the alias', () => {
  expect(bookToEntryFields(doc)).toMatchObject({
    title: 'Norwegian Wood',
    alias: 'ノルウェイの森',
    type: 'book',
    bookUnit: 'pages',
    author: '村上春樹',
    total: 390,
    coverUrl: 'https://covers.openlibrary.org/b/id/6391163-L.jpg',
    openLibraryUrl: 'https://openlibrary.org/works/OL2625457W',
  });
  expect(describeBook(doc)).toBe('村上春樹 · 1987 · 390 pages');
});

it('copes with a result that has little on it', () => {
  expect(bookToEntryFields({ key: '/works/OL1W', title: 'Dune', editions: { docs: [{ title: 'dune' }] } }))
    .toMatchObject({ title: 'dune', alias: '', author: '', total: null, coverUrl: '' });
  expect(describeBook({ key: '/works/OL1W', title: 'Dune' })).toBe('');
});

it('resizes only its own covers', () => {
  expect(openLibraryCoverSize('https://covers.openlibrary.org/b/id/5-L.jpg', 'M')).toBe('https://covers.openlibrary.org/b/id/5-M.jpg');
  expect(openLibraryCoverSize('https://example.com/5-L.jpg', 'M')).toBe('https://example.com/5-L.jpg');
});

it('searches once per title, and explains failures', async () => {
  const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ docs: [doc, { title: 'no key' }] }) }));
  vi.stubGlobal('fetch', fetch);
  expect(await searchBooks('norwegian wood')).toEqual([doc]);
  await searchBooks('Norwegian Wood ');
  expect(fetch).toHaveBeenCalledTimes(1);

  vi.stubGlobal('fetch', async () => ({ ok: false, status: 503 }));
  await expect(searchBooks('other')).rejects.toThrow('503');
  vi.stubGlobal('fetch', async () => { throw new TypeError('offline'); });
  await expect(searchBooks('other')).rejects.toThrow('Check your connection');
});
