// Keeps "episodes out so far" current for shows that are still airing, from
// AniList's schedule, and (on Android, if turned on) reminds you when the
// next episode of a show you're watching airs.
//
// Only entries linked to AniList (added from search or imported) and still
// releasing are checked. A show that has finished gets its final episode
// count. Checks are spaced out (CHECK_EVERY_MS) and shared by every open tab.

import { getAllItems, getMeta, putItems, setMeta } from './db';
import { anilistRequest } from './anilist';

const CHECK_EVERY_MS = 3 * 60 * 60 * 1000;
const CHECKED_KEY = 'airingCheckedAt';
const SCHEDULE_KEY = 'airingSchedule'; // { [anilistId]: { episode, airingAt } }

const AIRING_QUERY = `
query ($ids: [Int], $page: Int) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(id_in: $ids, type: ANIME) {
      id
      status
      episodes
      nextAiringEpisode { episode airingAt }
    }
  }
}`;

/** Entries whose episode count can still change. */
export function airingCandidates(items) {
  return items.filter(
    (i) => Number.isInteger(i.anilistId) && i.anilistId > 0 && i.type === 'anime' && !(i.total > 0) && i.ongoing
  );
}

/**
 * What AniList says about an entry, as changes to it (or null for none).
 * Finished shows get their final count; airing ones the number out so far,
 * which only ever goes up (someone may have counted ahead by hand).
 */
export function airingUpdate(item, media) {
  if (!media) return null;
  if (media.status === 'FINISHED' && media.episodes > 0) {
    return { total: media.episodes, ongoing: false, released: null };
  }
  const next = media.nextAiringEpisode?.episode;
  if (!(next > 1)) return null;
  const aired = next - 1;
  return aired > (item.released || 0) ? { released: aired } : null;
}

async function fetchAiring(ids, { signal } = {}) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    if (i > 0) await new Promise((r) => setTimeout(r, 2200)); // AniList allows ~30 requests a minute
    const data = await anilistRequest(AIRING_QUERY, { ids: ids.slice(i, i + 50), page: 1 }, { signal });
    for (const m of data?.Page?.media ?? []) found.set(m.id, m);
  }
  return found;
}

/**
 * Check AniList now if the last check is old enough (or `force`).
 * Returns { checked, updated: [{ item, before }] } or null if skipped.
 */
export async function checkAiring({ force = false, signal } = {}) {
  const last = Date.parse((await getMeta(CHECKED_KEY)) || '') || 0;
  if (!force && Date.now() - last < CHECK_EVERY_MS) return null;
  await setMeta(CHECKED_KEY, new Date().toISOString());

  const candidates = airingCandidates(await getAllItems());
  if (!candidates.length) return { checked: 0, updated: [] };
  const media = await fetchAiring([...new Set(candidates.map((i) => i.anilistId))], { signal });

  // When each followed show next airs, for reminders.
  const schedule = {};
  for (const m of media.values()) {
    if (m.nextAiringEpisode?.airingAt) schedule[m.id] = m.nextAiringEpisode;
  }
  await setMeta(SCHEDULE_KEY, schedule);

  // Read again right before writing, so an edit made while AniList answered
  // isn't overwritten; only the length fields change.
  const fresh = new Map(airingCandidates(await getAllItems()).map((i) => [i.id, i]));
  const updated = [];
  for (const item of fresh.values()) {
    const patch = airingUpdate(item, media.get(item.anilistId));
    if (patch) updated.push({ item: { ...item, ...patch }, before: item });
  }
  if (updated.length) await putItems(updated.map((u) => u.item));
  return { checked: candidates.length, updated };
}

/** { [anilistId]: { episode, airingAt (unix seconds) } } from the last check. */
export async function getAiringSchedule() {
  return (await getMeta(SCHEDULE_KEY)) || {};
}
