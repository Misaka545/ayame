import { useEffect, useState } from 'react';
import { getCoverBlob, subscribe, touchCover } from '../lib/db';
import { holdCover, releaseCover, requestCover } from '../lib/coverCache';
import { isCoverHash } from '../lib/sha256';
import { anilistCoverSize } from '../lib/anilist';

// Custom covers are shown through object URLs of their stored Blobs. Each
// is loaded when a card or carousel needs it, shared by everything showing
// the same cover, and released a little after the last one lets go (so
// scrolling back and forth doesn't reload it every time). A cover this
// device doesn't hold is asked for from the computer (coverCache.js), and a
// cover in use here is never dropped to make room.
const RELEASE_AFTER_MS = 20_000;
const loaded = new Map(); // hash -> { url, users, pending, timer }

function acquire(hash) {
  let entry = loaded.get(hash);
  if (!entry) {
    entry = { url: null, users: 0, pending: null, timer: null };
    loaded.set(hash, entry);
    holdCover(hash);
  }
  entry.users += 1;
  clearTimeout(entry.timer);
  touchCover(hash);
  if (entry.url) return Promise.resolve(entry.url);
  if (!entry.pending) {
    entry.pending = getCoverBlob(hash)
      .then((blob) => {
        entry.pending = null;
        if (!blob) {
          requestCover(hash);
          return null;
        }
        // Let go of in the meantime: don't leave an object URL behind.
        if (loaded.get(hash) !== entry || entry.users <= 0) return null;
        entry.url = URL.createObjectURL(blob);
        return entry.url;
      })
      .catch(() => {
        entry.pending = null;
        return null;
      });
  }
  return entry.pending;
}

function release(hash) {
  const entry = loaded.get(hash);
  if (!entry) return;
  entry.users -= 1;
  if (entry.users > 0) return;
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => {
    if (entry.users > 0) return;
    if (entry.url) URL.revokeObjectURL(entry.url);
    loaded.delete(hash);
    releaseCover(hash);
  }, RELEASE_AFTER_MS);
}

/** Whether an entry (or { coverUrl, coverRef }) has a cover to show. */
export const hasCover = (item) => !!(item?.coverUrl || isCoverHash(item?.coverRef));

/**
 * The image source for an entry's cover: its web/unsaved URL, or an object
 * URL of the stored custom cover. Only loads while `active` (e.g. the card is
 * near the screen) and gives the image up again when it isn't. Returns null
 * while loading, or when this device doesn't have the cover yet (it shows up
 * by itself once a sync brings it).
 */
export function useCoverSrc(item, active = true) {
  // AniList covers at their biggest size, also for entries added before
  const direct = item?.coverUrl ? anilistCoverSize(item.coverUrl, 'large') : null;
  const hash = !direct && active && isCoverHash(item?.coverRef) ? item.coverRef : null;
  const [state, setState] = useState({ hash: null, url: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!hash) return;
    let alive = true;
    acquire(hash).then((url) => alive && setState({ hash, url }));
    return () => {
      alive = false;
      release(hash);
    };
  }, [hash, attempt]);

  // Not on this device yet: try again whenever covers arrive.
  const missing = !!hash && state.hash === hash && !state.url;
  useEffect(() => {
    if (!missing) return;
    return subscribe((scope) => scope === 'covers' && setAttempt((n) => n + 1));
  }, [missing]);

  if (direct) return active ? direct : null;
  return hash && state.hash === hash ? state.url : null;
}

/**
 * True while `ref`'s element is on screen or within `margin` of it, so its
 * image can load just before it scrolls into view and be dropped once it's
 * far away. Always true when `enabled` is false.
 */
export function useNearViewport(ref, enabled = true, margin = '150% 0px') {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: margin });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enabled, margin]);
  return enabled ? near : true;
}
