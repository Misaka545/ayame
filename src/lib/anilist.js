// Minimal client for the public AniList GraphQL API (no auth needed for search).
// Docs: https://docs.anilist.co — rate limit is ~30 requests/minute per IP.

const ENDPOINT = 'https://graphql.anilist.co';

const SEARCH_QUERY = `
query ($search: String, $perPage: Int) {
  Page(perPage: $perPage) {
    media(search: $search, sort: SEARCH_MATCH, isAdult: false) {
      id
      type
      format
      episodes
      chapters
      volumes
      seasonYear
      startDate { year }
      title { romaji english }
      genres
      coverImage { large }
      siteUrl
    }
  }
}`;

const cache = new Map();

export class AniListError extends Error {
  constructor(message, { rateLimited = false } = {}) {
    super(message);
    this.name = 'AniListError';
    this.rateLimited = rateLimited;
  }
}

const FORMAT_LABELS = {
  TV: 'TV',
  TV_SHORT: 'TV Short',
  MOVIE: 'Movie',
  SPECIAL: 'Special',
  OVA: 'OVA',
  ONA: 'ONA',
  MUSIC: 'Music',
  MANGA: 'Manga',
  NOVEL: 'Light Novel',
  ONE_SHOT: 'One Shot',
};

// Map an AniList media object onto this app's entry fields.
export function toEntryFields(media) {
  const isAnime = media.type === 'ANIME';
  let type;
  let total;
  if (isAnime) {
    type = media.format === 'MOVIE' ? 'movie' : 'anime';
    total = media.episodes;
  } else if (media.format === 'NOVEL') {
    type = 'book';
    total = media.volumes || media.chapters;
  } else {
    type = 'manga';
    total = media.chapters;
  }

  const english = media.title?.english?.trim();
  const romaji = media.title?.romaji?.trim();
  const title = english || romaji || '';
  const alias = english && romaji && english !== romaji ? romaji : '';

  return {
    title,
    alias,
    type,
    total: total && total > 0 ? total : null,
    coverUrl: media.coverImage?.large || '',
    // AniList genres make a good starting set of tags
    tags: (media.genres || []).slice(0, 5),
    anilistId: media.id,
    anilistUrl: media.siteUrl || `https://anilist.co/${isAnime ? 'anime' : 'manga'}/${media.id}`,
  };
}

// Short description line for a search result, e.g. "TV · 2023 · 28 eps"
export function describeMedia(media) {
  const parts = [FORMAT_LABELS[media.format] || (media.type === 'ANIME' ? 'Anime' : 'Manga')];
  const year = media.seasonYear || media.startDate?.year;
  if (year) parts.push(String(year));
  if (media.type === 'ANIME' && media.episodes) {
    parts.push(`${media.episodes} ep${media.episodes === 1 ? '' : 's'}`);
  } else if (media.chapters) {
    parts.push(`${media.chapters} ch`);
  } else if (media.volumes) {
    parts.push(`${media.volumes} vol`);
  }
  return parts.join(' · ');
}

export async function searchAniList(search, { signal, perPage = 8 } = {}) {
  const query = search.trim();
  if (query.length < 2) return [];

  const key = query.toLowerCase();
  if (cache.has(key)) return cache.get(key);

  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: SEARCH_QUERY, variables: { search: query, perPage } }),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new AniListError('Could not reach AniList. Check your connection.');
  }

  if (response.status === 429) {
    throw new AniListError('AniList rate limit reached. Wait a moment and try again.', { rateLimited: true });
  }
  if (!response.ok) {
    throw new AniListError(`AniList search failed (${response.status}).`);
  }

  const json = await response.json();
  const results = json?.data?.Page?.media ?? [];
  cache.set(key, results);
  return results;
}
