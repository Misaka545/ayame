import { describe, expect, it } from 'vitest';
import { planProgressRecord, planViewingRecords } from './history';
import { sanitizeHistoryRecord } from './backup';
import { activityGrid, streakSummary } from './stats';

const movie = (status, rewatches = 0) => ({ id: 1, title: 'M', type: 'movie', status, rewatches });
const now = new Date(2026, 2, 11, 12);

describe('planViewingRecords', () => {
  it('logs each viewing with its own date', () => {
    const first = planViewingRecords(movie('planned'), movie('completed'), [], now.getTime());
    expect(first.put).toEqual([
      { itemId: 1, title: 'M', type: 'movie', from: 0, to: 1, at: now.toISOString(), viewing: true },
    ]);
    const again = planViewingRecords(movie('completed'), movie('completed', 1), [{ ...first.put[0], id: 'a' }], now.getTime() + 1000);
    expect(again.put).toHaveLength(1);
    expect(again.put[0]).toMatchObject({ from: 1, to: 2 });
  });

  it('takes back the latest viewing, leaving the rest and older records alone', () => {
    const records = [
      { id: 'old', from: 0, to: 3 }, // counted in parts, before 0.5.0
      { id: 'a', from: 0, to: 1, viewing: true },
      { id: 'b', from: 1, to: 2, viewing: true },
    ];
    expect(planViewingRecords(movie('completed', 1), movie('completed'), records)).toEqual({ put: [], remove: ['b'] });
    expect(planViewingRecords(movie('completed', 1), movie('planned'), records).remove).toEqual(['a', 'b']);
  });

  it('logs nothing for an entry just turned into a movie', () => {
    expect(planViewingRecords({ id: 1, type: 'anime', status: 'watching' }, movie('completed'), [])).toEqual({ put: [], remove: [] });
  });
});

describe('book records', () => {
  const book = (current, bookUnit) => ({ id: 2, title: 'B', type: 'book', bookUnit, current });

  it('remember their unit, and different units are not merged', () => {
    const { put } = planProgressRecord(book(0, 'pages'), book(40, 'pages'), null, now.getTime());
    expect(put.unit).toBe('pages');
    const next = planProgressRecord(book(40, 'chapters'), book(41, 'chapters'), { ...put, id: 'x' }, now.getTime());
    expect(next.put).toMatchObject({ from: 40, to: 41, unit: 'chapters' });
  });

  it('survive a backup, as viewings do', () => {
    const raw = { id: 'x', itemId: 2, from: 0, to: 1, at: now.toISOString(), title: '', type: 'book' };
    expect(sanitizeHistoryRecord({ ...raw, unit: 'pages' }).unit).toBe('pages');
    expect(sanitizeHistoryRecord({ ...raw, viewing: true }).viewing).toBe(true);
    expect(sanitizeHistoryRecord({ ...raw, unit: 'nonsense' })).not.toHaveProperty('unit');
  });
});

describe('activity', () => {
  it('weighs pages and movies against episodes, and counts them as logged', () => {
    const at = now.toISOString();
    const history = [
      { itemId: 1, type: 'movie', from: 0, to: 1, at, viewing: true },
      { itemId: 2, type: 'book', from: 0, to: 100, at, unit: 'pages' },
      { itemId: 3, type: 'book', from: 0, to: 20, at }, // no unit: the book's
      { itemId: 4, type: 'anime', from: 0, to: 2, at },
    ];
    const grid = activityGrid(history, [{ id: 3, type: 'book', bookUnit: 'pages' }], 1, now);
    const today = grid.columns[0].find((c) => c.units > 0);
    expect(today.units).toBe(4 + 5 + 1 + 2);
    expect(today.counts).toEqual({ movie: 1, pg: 120, ep: 2 });
    expect(streakSummary(history).longest).toBe(1);
  });
});
