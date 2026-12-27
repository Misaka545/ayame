import { describe, expect, it } from 'vitest';
import { leftToFinish, weeklyPace, weeklyProgress, weeksToFinish } from './stats';

const items = [
  { id: 1, type: 'anime', title: 'A', status: 'watching', current: 10, total: 12 },
  { id: 2, type: 'manga', title: 'M', status: 'watching', current: 50, total: 0, ongoing: true, released: 80 },
  { id: 3, type: 'book', title: 'B', status: 'watching', current: 1, total: 3 },
  { id: 4, type: 'anime', title: 'Done', status: 'completed', current: 12, total: 12 },
  { id: 6, type: 'book', bookUnit: 'pages', title: 'P', status: 'watching', current: 260, total: 300 },
  { id: 5, type: 'anime', title: 'Open-ended', status: 'watching', current: 4 },
];
// Wednesday 2026-03-11, local time
const now = new Date(2026, 2, 11, 12);
const at = (y, m, d) => new Date(y, m, d, 20).toISOString();

describe('weeklyProgress', () => {
  it('sums episodes and chapters per Monday-to-Sunday week', () => {
    const history = [
      { itemId: 1, from: 8, to: 10, at: at(2026, 2, 9) }, // Mon, this week
      { itemId: 2, from: 40, to: 50, at: at(2026, 2, 8) }, // Sun, last week
      { itemId: 1, from: 7, to: 8, at: at(2026, 2, 2) }, // Mon, last week
      { itemId: 1, from: 8, to: 7, at: at(2026, 2, 3) }, // going back doesn't count
      { itemId: 3, from: 0, to: 1, at: at(2026, 2, 9) }, // a volume
      { itemId: 6, from: 0, to: 60, at: at(2026, 2, 2), unit: 'pages' },
      { itemId: 6, from: 3, to: 4, at: at(2026, 2, 2), unit: 'chapters' }, // before it counted pages
      { itemId: 1, from: 1, to: 2, at: at(2025, 0, 1) }, // too old
    ];
    const weeks = weeklyProgress(history, items, 3, now);
    expect(weeks.map((w) => w.key)).toEqual(['2026-02-23', '2026-03-02', '2026-03-09']);
    expect(weeks.map((w) => [w.episodes, w.chapters, w.pages, w.volumes])).toEqual([[0, 0, 0, 0], [1, 11, 60, 0], [2, 0, 0, 1]]);
  });
});

describe('weeklyPace', () => {
  it('averages the finished weeks, quiet ones included', () => {
    const weekly = [
      { episodes: 4, chapters: 0, pages: 100, volumes: 0 },
      { episodes: 0, chapters: 6, pages: 40, volumes: 1 },
      { episodes: 99, chapters: 99, pages: 99, volumes: 99 }, // this week: not over yet
    ];
    expect(weeklyPace(weekly)).toEqual({ episodes: 2, chapters: 3, pages: 70, volumes: 0.5, weeks: 2 });
  });
});

describe('leftToFinish', () => {
  it('counts what is left of entries in progress with a known end', () => {
    const left = leftToFinish(items);
    expect(left.episodes).toEqual({ left: 2, entries: 1 });
    expect(left.chapters).toEqual({ left: 30, entries: 1 });
    expect(left.pages).toEqual({ left: 40, entries: 1 });
    expect(left.closest.map((e) => [e.title, e.left, e.unit, e.airing])).toEqual([
      ['A', 2, 'ep', false],
      ['P', 40, 'pg', false], // as long as 2 episodes; ties go by title
      ['B', 2, 'vol', false],
      ['M', 30, 'ch', true],
    ]);
  });
});

describe('weeksToFinish', () => {
  it('rounds up, and has no answer without a pace', () => {
    expect(weeksToFinish(10, 3)).toBe(4);
    expect(weeksToFinish(0, 0)).toBe(0);
    expect(weeksToFinish(5, 0)).toBeNull();
  });
});
