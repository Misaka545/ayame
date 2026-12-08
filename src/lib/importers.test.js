import { describe, expect, it } from 'vitest';
import { fromAniListEntries, planImport } from './importers';

const media = (o = {}) => ({
  id: 21,
  idMal: 21,
  type: 'ANIME',
  format: 'TV',
  episodes: null,
  status: 'RELEASING',
  nextAiringEpisode: { episode: 1101 },
  title: { english: 'One Piece', romaji: 'ONE PIECE' },
  genres: ['Action', 'Adventure'],
  coverImage: { large: 'https://example.com/op.jpg' },
  siteUrl: 'https://anilist.co/anime/21',
  ...o,
});

const entry = (o = {}) => ({ status: 'CURRENT', score: 4, progress: 1090, notes: '', media: media(), ...o });

describe('fromAniListEntries', () => {
  it('maps list entries, keeping an airing show airing', () => {
    const [c] = fromAniListEntries([entry()]);
    expect(c).toMatchObject({
      title: 'One Piece',
      type: 'anime',
      status: 'watching',
      current: 1090,
      rating: 4,
      ongoing: true,
      released: 1100,
      anilistId: 21,
      malId: 21,
    });
  });
});

describe('planImport', () => {
  it('adds new entries with their airing state', () => {
    const plan = planImport([], fromAniListEntries([entry()]));
    expect(plan.added).toHaveLength(1);
    expect(plan.added[0]).toMatchObject({ ongoing: true, released: 1100, anilistId: 21 });
  });

  it('updates a matching entry and keeps your notes and tags', () => {
    const existing = [{ id: 5, title: 'One Piece', type: 'anime', status: 'planned', current: 0, notes: 'mine', tags: ['fav'], anilistId: 21 }];
    const plan = planImport(existing, fromAniListEntries([entry({ notes: 'theirs' })]));
    expect(plan.added).toHaveLength(0);
    expect(plan.updated[0]).toMatchObject({ id: 5, status: 'watching', current: 1090, ongoing: true, released: 1100 });
    expect(plan.updated[0].notes).toBe('mine\n\ntheirs');
    expect(plan.updated[0].tags).toEqual(expect.arrayContaining(['fav', 'Action']));
  });

  it('leaves matches alone in skip mode', () => {
    const existing = [{ id: 5, title: 'One Piece', type: 'anime', status: 'planned', anilistId: 21 }];
    const plan = planImport(existing, fromAniListEntries([entry()]), 'skip');
    expect(plan.skipped).toHaveLength(1);
    expect(plan.toWrite).toHaveLength(0);
  });
});
