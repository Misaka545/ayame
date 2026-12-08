import { describe, expect, it } from 'vitest';
import { airingCandidates, airingUpdate } from './airing';
import { plannedReminders } from './episodeReminders';

const show = (o = {}) => ({ id: 1, title: 'Show', type: 'anime', status: 'watching', current: 3, ongoing: true, anilistId: 10, ...o });

describe('airingCandidates', () => {
  it('follows airing anime linked to AniList only', () => {
    const items = [
      show(),
      show({ id: 2, anilistId: undefined }),
      show({ id: 3, total: 12, ongoing: false }),
      show({ id: 4, type: 'manga' }),
      show({ id: 5, ongoing: false }),
    ];
    expect(airingCandidates(items).map((i) => i.id)).toEqual([1]);
  });
});

describe('airingUpdate', () => {
  it('counts episodes aired so far', () => {
    expect(airingUpdate(show({ released: 4 }), { status: 'RELEASING', nextAiringEpisode: { episode: 7 } })).toEqual({ released: 6 });
  });

  it('never lowers a count', () => {
    expect(airingUpdate(show({ released: 8 }), { status: 'RELEASING', nextAiringEpisode: { episode: 7 } })).toBeNull();
  });

  it('sets the final total once the show has finished', () => {
    expect(airingUpdate(show({ released: 11 }), { status: 'FINISHED', episodes: 12 })).toEqual({ total: 12, ongoing: false, released: null });
  });

  it('leaves the entry alone when AniList knows nothing new', () => {
    expect(airingUpdate(show(), { status: 'RELEASING', nextAiringEpisode: null })).toBeNull();
    expect(airingUpdate(show(), undefined)).toBeNull();
  });
});

describe('plannedReminders', () => {
  const now = Date.UTC(2026, 0, 1);
  const inAnHour = now / 1000 + 3600;

  it('schedules the next episode of shows being watched', () => {
    const [r] = plannedReminders([show()], { 10: { episode: 5, airingAt: inAnHour } }, now);
    expect(r).toMatchObject({ id: 10, title: 'Show', body: 'Episode 5 is out' });
    expect(r.at).toBeGreaterThan(inAnHour * 1000);
  });

  it('skips shows not being watched and times already past', () => {
    const schedule = { 10: { episode: 5, airingAt: inAnHour }, 11: { episode: 2, airingAt: now / 1000 - 7200 } };
    expect(plannedReminders([show({ status: 'planned' }), show({ id: 2, anilistId: 11 })], schedule, now)).toEqual([]);
  });
});
