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
      status
      nextAiringEpisode { episode }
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

  const knownTotal = total && total > 0 ? total : null;
  // Still coming out and no final count yet: track it as "releasing", with
  // the number aired so far when AniList knows it (next episode - 1).
  const releasing = media.status === 'RELEASING' && !knownTotal;
  const airedSoFar = media.nextAiringEpisode?.episode > 1 ? media.nextAiringEpisode.episode - 1 : null;

  return {
    title,
    alias,
    type,
    total: knownTotal,
    ongoing: releasing,
    released: releasing ? airedSoFar : null,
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

// POST a GraphQL query; turns network, rate-limit and API errors into AniListError.
export async function anilistRequest(query, variables, { signal } = {}) {
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new AniListError('Could not reach AniList. Check your connection.');
  }

  if (response.status === 429) {
    throw new AniListError('AniList rate limit reached. Wait a minute and try again.', { rateLimited: true });
  }

  let json = null;
  try {
    json = await response.json();
  } catch {
    // fall through to the status check below
  }
  if (!response.ok || json?.errors?.length) {
    const message = json?.errors?.[0]?.message;
    const err = new AniListError(message ? `AniList: ${message}` : `AniList request failed (${response.status}).`);
    err.status = response.status;
    throw err;
  }
  return json.data;
}

export async function searchAniList(search, { signal, perPage = 8 } = {}) {
  const query = search.trim();
  if (query.length < 2) return [];

  const key = query.toLowerCase();
  if (cache.has(key)) return cache.get(key);

  const data = await anilistRequest(SEARCH_QUERY, { search: query, perPage }, { signal });
  const results = data?.Page?.media ?? [];
  cache.set(key, results);
  if (cache.size > 200) cache.delete(cache.keys().next().value); // oldest first
  return results;
}

// ---- importing ----

const MEDIA_FIELDS = `
  id
  idMal
  type
  format
  episodes
  chapters
  volumes
  status
  nextAiringEpisode { episode }
  title { romaji english }
  genres
  coverImage { large }
  siteUrl
`;

const USER_LIST_QUERY = `
query ($name: String, $type: MediaType) {
  MediaListCollection(userName: $name, type: $type) {
    lists {
      isCustomList
      entries {
        status
        score(format: POINT_5)
        progress
        progressVolumes
        notes
        startedAt { year month day }
        completedAt { year month day }
        media { ${MEDIA_FIELDS} }
      }
    }
  }
}`;

const BY_MAL_ID_QUERY = `
query ($ids: [Int], $type: MediaType) {
  Page(perPage: 50) {
    media(idMal_in: $ids, type: $type) { ${MEDIA_FIELDS} }
  }
}`;

/**
 * Fetch a user's public anime and manga lists. Returns raw list entries
 * (each with its `media`), de-duplicated across custom lists.
 */
export async function fetchAniListUserLists(userName, { signal } = {}) {
  const name = userName.trim();
  const all = [];
  for (const type of ['ANIME', 'MANGA']) {
    let data;
    try {
      data = await anilistRequest(USER_LIST_QUERY, { name, type }, { signal });
    } catch (err) {
      if (err.status === 404) throw new AniListError(`No AniList user named "${name}" was found.`);
      throw err;
    }
    const seen = new Set();
    for (const list of data?.MediaListCollection?.lists ?? []) {
      for (const entry of list.entries ?? []) {
        // An entry can appear in a custom list as well as its status list
        if (!entry?.media || seen.has(entry.media.id)) continue;
        seen.add(entry.media.id);
        all.push(entry);
      }
    }
  }
  return all;
}

/**
 * Look up AniList media by MyAnimeList ids (50 per request, paced for the
 * rate limit). Returns Map(malId -> media).
 */
export async function fetchMediaByMalIds(malIds, type, { signal, onProgress } = {}) {
  const found = new Map();
  const ids = [...new Set(malIds.filter((id) => Number.isInteger(id) && id > 0))];
  for (let i = 0; i < ids.length; i += 50) {
    if (i > 0) await new Promise((r) => setTimeout(r, 2200)); // stay under ~30 req/min
    const data = await anilistRequest(BY_MAL_ID_QUERY, { ids: ids.slice(i, i + 50), type }, { signal });
    for (const media of data?.Page?.media ?? []) {
      if (media.idMal) found.set(media.idMal, media);
    }
    onProgress?.(Math.min(i + 50, ids.length), ids.length);
  }
  return found;
}
