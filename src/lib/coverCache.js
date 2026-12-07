// Custom covers a phone doesn't hold, loaded from the computer when shown.
//
// useCoverSrc asks for a cover it can't find on this device; requests made
// close together go to the computer as one, over the same encrypted channel
// as sync. Fetched covers make room for themselves by dropping the covers
// shown least recently, but never one that's on screen or that the computer
// doesn't have yet.
import { evictCovers, isQuotaError, putCovers } from './db';
import { getCoverLimit } from './coverLimit';
import { fetchCoversFromHost, getPairedHost } from './sync';
import { httpTransport, isDesktopApp } from './platform';
import { fetchFromArchive, forgetArchiveMisses } from './coverArchive';

// The computer keeps every cover; there's nothing to fetch on it.
export const isCoverHub = () => isDesktopApp();

// ---- covers on screen (never dropped) ----

const onScreen = new Map(); // hash -> users

export function holdCover(hash) {
  onScreen.set(hash, (onScreen.get(hash) || 0) + 1);
}

export function releaseCover(hash) {
  const n = (onScreen.get(hash) || 0) - 1;
  if (n > 0) onScreen.set(hash, n);
  else onScreen.delete(hash);
}

/** Bring this device's covers back under its limit. Returns { count, bytes }. */
export async function enforceCoverLimit() {
  if (isCoverHub()) return { count: 0, bytes: 0 };
  const { limit } = await getCoverLimit();
  if (!Number.isFinite(limit)) return { count: 0, bytes: 0 };
  return evictCovers(limit, { keep: [...onScreen.keys()] });
}

// ---- fetching on demand ----

const BATCH = 16; // covers per request (the computer answers with up to 24 MB)
const OFFLINE_RETRY_MS = 60_000;
// Shorter than a sync's wait: someone is looking at a placeholder.
const FETCH_TIMEOUT_MS = 20_000;

const queue = new Set();
const inFlight = new Set();
const nowhere = new Set(); // neither the computer nor Drive has these
const waiting = new Set(); // couldn't be loaded for now
let offlineUntil = 0;
let timer = null;
let busy = false; // one request at a time

const schedule = () => {
  if (!timer && !busy && queue.size) timer = setTimeout(flush, 120);
};

/**
 * Ask for a cover this device doesn't have: from the computer, or from the
 * Google Drive archive when the computer can't be reached (or doesn't have
 * it). When it arrives it's stored and announced ('covers'), and the image
 * shows up by itself.
 */
export function requestCover(hash) {
  if (isCoverHub() || nowhere.has(hash) || inFlight.has(hash)) return;
  queue.add(hash);
  schedule();
}

/** The computer is reachable again (a sync just worked): ask for what had to wait. */
export function retryCoverRequests() {
  offlineUntil = 0;
  nowhere.clear();
  forgetArchiveMisses();
  for (const hash of waiting) queue.add(hash);
  waiting.clear();
  schedule();
}

// From the computer, if paired and not known to be away. Returns the covers
// and which hashes are still needed; marks the computer away on failure.
async function fromComputer(want) {
  const pairing = Date.now() >= offlineUntil ? await getPairedHost() : null;
  if (!pairing) return { covers: [], rest: want, reached: false };
  try {
    const send = httpTransport(pairing, { timeoutMs: FETCH_TIMEOUT_MS });
    const { covers, unknown } = await fetchCoversFromHost(send, want);
    const got = new Set(covers.map((c) => c.hash));
    // Not asked about (over the batch size) or unknown there.
    return { covers, rest: want.filter((h) => !got.has(h)), unknown: new Set(unknown), reached: true };
  } catch {
    // Not at home, or the computer is off: try it again later, quietly.
    offlineUntil = Date.now() + OFFLINE_RETRY_MS;
    return { covers: [], rest: want, reached: false };
  }
}

async function store(covers) {
  // Make room first, so a full device doesn't refuse the write.
  const { limit } = await getCoverLimit();
  const incoming = covers.reduce((n, c) => n + Math.ceil((c.data?.length || 0) * 0.75), 0);
  if (Number.isFinite(limit)) {
    await evictCovers(Math.max(0, limit - incoming), { keep: [...onScreen.keys()] });
  }
  await putCovers(covers, { usedAt: Date.now() });
}

async function flush() {
  timer = null;
  busy = true;
  const want = [...queue].slice(0, BATCH);
  want.forEach((h) => {
    queue.delete(h);
    inFlight.add(h);
  });
  try {
    const computer = await fromComputer(want);
    // The computer answers with up to 24 MB; what didn't fit goes next time.
    const later = computer.reached ? computer.rest.filter((h) => !computer.unknown.has(h)) : [];
    later.forEach((h) => queue.add(h));
    const forDrive = computer.reached ? computer.rest.filter((h) => computer.unknown.has(h)) : computer.rest;
    const fromDrive = forDrive.length ? await fetchFromArchive(forDrive).catch(() => []) : [];
    const covers = [...computer.covers, ...fromDrive];
    const found = new Set(covers.map((c) => c.hash));
    for (const hash of forDrive) {
      if (found.has(hash)) continue;
      if (computer.reached) nowhere.add(hash); // the computer and Drive both lack it
      else waiting.add(hash); // ask again after the next sync
    }
    if (covers.length) await store(covers);
  } catch (err) {
    if (isQuotaError(err)) console.warn('No space for more covers on this device.');
    else console.error('Could not load covers:', err);
  } finally {
    want.forEach((h) => inFlight.delete(h));
    busy = false;
    schedule();
  }
}
