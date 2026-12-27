import { describe, expect, it } from 'vitest';
import { anilistCoverSize, toEntryFields } from './anilist';

const CDN = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover';

describe('AniList covers', () => {
  it('takes the biggest cover for new entries', () => {
    const media = {
      type: 'ANIME', format: 'TV', episodes: 12, status: 'FINISHED', title: { romaji: 'A' },
      coverImage: { large: `${CDN}/medium/bx1-a.jpg`, extraLarge: `${CDN}/large/bx1-a.jpg` },
    };
    expect(toEntryFields(media).coverUrl).toBe(`${CDN}/large/bx1-a.jpg`);
  });

  it('switches an AniList cover between sizes and leaves other addresses alone', () => {
    expect(anilistCoverSize(`${CDN}/medium/bx1-a.jpg`, 'large')).toBe(`${CDN}/large/bx1-a.jpg`);
    expect(anilistCoverSize('https://s4.anilist.co/file/anilistcdn/media/manga/cover/small/b2.png', 'large'))
      .toBe('https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/b2.png');
    expect(anilistCoverSize('https://example.com/cover/medium/x.jpg', 'large')).toBe('https://example.com/cover/medium/x.jpg');
    expect(anilistCoverSize('data:image/png;base64,AAAA', 'large')).toBe('data:image/png;base64,AAAA');
    expect(anilistCoverSize('', 'large')).toBe('');
  });
});
