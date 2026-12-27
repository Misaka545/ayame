import { describe, expect, it } from 'vitest';
import { formatRuntime, migrateLegacyType, normalizeType, timesWatched, unitsFor } from './mediaTypes';
import { sanitizeImportedItem } from './items';
import { summarize } from './stats';

describe('media types', () => {
  it('turns magazines into books that count chapters, keeping progress', () => {
    const old = { id: 1, title: 'Mag', type: 'magazine', current: 7, total: 12 };
    expect(migrateLegacyType(old)).toEqual({ ...old, type: 'book', bookUnit: 'chapters' });
    expect(migrateLegacyType({ id: 2, type: 'manga' })).toBeNull();
    expect(sanitizeImportedItem(old)).toMatchObject({ type: 'book', bookUnit: 'chapters', current: 7 });
    expect(normalizeType('magazine')).toBe('book');
    expect(normalizeType('nonsense')).toBe('anime');
  });

  it('moves movies out of statuses they no longer have', () => {
    const m = (o) => migrateLegacyType({ id: 3, type: 'movie', ...o })?.status;
    expect(m({ status: 'watching', current: 1, total: 1 })).toBe('completed');
    expect(m({ status: 'watching', current: 1 })).toBe('completed');
    expect(m({ status: 'on-hold', current: 1, total: 3 })).toBe('planned');
    expect(m({ status: 'watching', current: 0 })).toBe('planned');
    expect(m({ status: 'dropped' })).toBeUndefined();
  });

  it('counts books in their own unit; older books count volumes', () => {
    expect(unitsFor({ type: 'book', bookUnit: 'pages' }).short).toBe('pg');
    expect(unitsFor({ type: 'book' }).long).toBe('volumes');
    expect(unitsFor({ type: 'manga' }).short).toBe('ch');
  });

  it('counts movie viewings and running time', () => {
    expect(timesWatched({ status: 'planned', rewatches: 3 })).toBe(0);
    expect(timesWatched({ status: 'completed', rewatches: 1 })).toBe(2);
    expect(formatRuntime(124)).toBe('2h 4m');
    expect(formatRuntime(60)).toBe('1h');
    expect(formatRuntime(45)).toBe('45m');
    expect(formatRuntime(0)).toBe('');
  });

  it('sums books, pages and movie hours for stats', () => {
    const s = summarize([
      { type: 'book', bookUnit: 'pages', status: 'completed', current: 300 },
      { type: 'book', status: 'watching', current: 2 },
      { type: 'movie', status: 'completed', rewatches: 1, runtime: 100 },
      { type: 'movie', status: 'planned', runtime: 90 },
    ]);
    expect(s).toMatchObject({ booksRead: 1, pagesRead: 300, moviesWatched: 1, movieMinutes: 200 });
  });
});
