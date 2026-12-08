// Peer-to-peer sync over the local network (no cloud).
//
// One device (the desktop app) acts as host; others connect to it with the
// address + one-time token shown in its pairing QR code. The token is never
// sent: it is the key that encrypts every message (syncCrypto.js).
//
// A sync is one exchange of records, then (only if needed) one of covers:
// 1. The client sends what changed since its last push and asks for what
//    changed on the host since its last pull. Both sides merge with
//    last-writer-wins (see applyRemoteChanges in db.js). Records only point
//    to their cover by hash, and the host lists the covers it is missing.
// 2. The client sends those covers and asks for the ones it is missing, in
//    batches (covers are kept full size). Each side checks that a cover
//    matches its hash before keeping it. The computer keeps every cover; a
//    phone only fetches as many as fit its space limit (coverLimit.js) and
//    loads the others one by one when they're shown (coverCache.js).
//
// Watermarks are kept per peer and per direction, each in the clock of the
// device that produced the changes, so clock differences between devices
// don't lose updates.

import {
  applyRemoteChanges, getChangesSince, getCoverUsage, getCovers, getMeta, hasCovers, isQuotaError, markCoversOnHost,
  missingCoverRefs, newId, putCovers, setMeta,
} from './db';
import { getCoverLimit } from './coverLimit';
import { getArchiveKey, receiveArchiveKey } from './archiveKey';

// 2: encrypted messages, covers exchanged by hash.
export const SYNC_PROTOCOL = 2;

// Image data per covers request/answer. Well under the computer's request
// limit even after encryption and base64.
const COVER_BATCH_BYTES = 24 * 1024 * 1024;

// A phone stops fetching covers once less room than this is left under its
// limit, rather than fetching one just to drop another.
const MIN_FETCH_ROOM = 2 * 1024 * 1024;

// ---- identity ----

export async function getDeviceInfo() {
  let device = await getMeta('device');
  if (!device) {
    device = { id: newId(), name: defaultDeviceName(), createdAt: new Date().toISOString() };
    await setMeta('device', device);
  }
  return device;
}

export async function setDeviceName(name) {
  const device = await getDeviceInfo();
  const next = { ...device, name: name.trim().slice(0, 40) || device.name };
  await setMeta('device', next);
  return next;
}

function defaultDeviceName() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  if (/Android/i.test(ua)) return 'Android phone';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac/i.test(ua)) return 'Mac';
  return 'This device';
}

// ---- peers ----

const PEERS_KEY = 'peers';

/** Map of peerId -> { id, name, lastSyncAt, pushedUpTo, pulledUpTo, address? } */
export async function getPeers() {
  return (await getMeta(PEERS_KEY)) || {};
}

async function updatePeer(id, patch) {
  const peers = await getPeers();
  peers[id] = { ...(peers[id] || { id }), ...patch };
  await setMeta(PEERS_KEY, peers);
  return peers[id];
}

export async function forgetPeer(id) {
  const peers = await getPeers();
  delete peers[id];
  await setMeta(PEERS_KEY, peers);
}

const countChanges = (c) => (c?.items?.length || 0) + (c?.history?.length || 0);

// Watermarks are stored a little in the past. A write is timestamped just
// before it commits, so one stamped right before a sync but committed after
// its read would otherwise be skipped for good. Re-sending the few records
// changed in this window is harmless: applying them again is a no-op.
const WATERMARK_OVERLAP_MS = 10_000;
const rewind = (iso) => (iso ? new Date(new Date(iso).getTime() - WATERMARK_OVERLAP_MS).toISOString() : iso);

const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

// Conflicts go to the newest edit, so a device whose clock runs ahead would
// win every conflict, silently. Syncs between devices whose clocks differ by
// more than this are refused instead. Generous enough for a slow upload;
// clocks set automatically agree within seconds.
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

function describeGap(ms) {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 120) return `${minutes} minutes`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 48) return `${hours} hours`;
  const days = Math.round(ms / 86_400_000);
  return `${days} days`;
}

/** An error message when `remoteNow` (ISO) is too far from `localNow`, else null. */
export function clockSkewError(remoteNow, localNow = Date.now()) {
  if (!isIso(remoteNow)) return null; // older app versions don't send their time
  const gap = Date.parse(remoteNow) - localNow;
  if (Math.abs(gap) <= MAX_CLOCK_SKEW_MS) return null;
  return (
    `The phone's clock is ${describeGap(Math.abs(gap))} ${gap > 0 ? 'ahead of' : 'behind'} the computer's. ` +
    'Turn on automatic date and time on both devices, then sync again.'
  );
}

// ---- host side ----

/**
 * Handle one request from a client (called by the desktop's LAN server bridge
 * once the message has decrypted with the pairing key).
 * request: { kind: 'records', protocol, deviceId, deviceName, requestId, sentAt, since, changes }
 *      or  { kind: 'covers',  protocol, deviceId, requestId, sentAt, covers, want, maxBytes? }
 * The answer echoes requestId, so the client can tell it isn't a replay.
 */
export async function handleSyncRequest(request) {
  const requestId = typeof request?.requestId === 'string' ? request.requestId.slice(0, 64) : undefined;
  const answer = (body) => ({ ...body, requestId });
  if (request?.protocol !== SYNC_PROTOCOL) {
    return answer({ error: 'Incompatible app versions. Update Ayame on both devices.' });
  }
  const { deviceId } = request;
  if (typeof deviceId !== 'string' || !deviceId || deviceId.length > 100) {
    return answer({ error: 'The other device sent an invalid request.' });
  }
  // Checked before merging anything: wrong timestamps can't be taken back.
  const skew = clockSkewError(request.sentAt);
  if (skew) return answer({ error: skew });

  const me = await getDeviceInfo();
  if (request.kind === 'covers') {
    const stored = await putCovers(request.covers);
    const want = Array.isArray(request.want) ? request.want : [];
    // One batch of what was asked for; `unknown` lists what this device
    // doesn't have, so the client stops asking for it.
    // A phone near its space limit asks for less (`maxBytes`, optional).
    const asked = Number.isFinite(request.maxBytes) && request.maxBytes > 0 ? request.maxBytes : COVER_BATCH_BYTES;
    const covers = await getCovers(want, { maxBytes: Math.min(asked, COVER_BATCH_BYTES) });
    const have = await hasCovers(want);
    const unknown = want.filter((h) => !have.has(h));
    return answer({ protocol: SYNC_PROTOCOL, deviceId: me.id, covers, unknown, stored });
  }

  const startedAt = new Date().toISOString();
  const received = await applyRemoteChanges(request.changes, { from: deviceId });
  // Everything that changed here since the client's last pull, except the
  // versions the client itself sent us.
  const changes = await getChangesSince(isIso(request.since) ? request.since : null, { excludeFrom: deviceId });
  await updatePeer(deviceId, {
    name: typeof request.deviceName === 'string' ? request.deviceName.slice(0, 40) : 'Device',
    lastSyncAt: startedAt,
    role: 'client',
  });
  return answer({
    protocol: SYNC_PROTOCOL,
    deviceId: me.id,
    deviceName: me.name,
    now: startedAt,
    changes,
    received,
    // Covers the host's entries point to but it doesn't have: the client
    // sends the ones it has in the covers step.
    missingCovers: await missingCoverRefs(),
    // Lets a phone read the Google Drive cover archive (coverArchive.js).
    archiveKey: (await getArchiveKey()) || undefined,
  });
}

// ---- client side ----

function checkAnswer(response, requestId) {
  if (!response || response.error) {
    throw new Error(response?.error || 'The other device did not answer.');
  }
  if (response.protocol !== SYNC_PROTOCOL) {
    throw new Error('Incompatible app versions. Update Ayame on both devices.');
  }
  if (response.requestId !== requestId) {
    throw new Error('The other device sent an answer to a different request. Try again.');
  }
  if (typeof response.deviceId !== 'string' || !response.deviceId) {
    throw new Error('The other device sent an invalid answer.');
  }
}

/**
 * Run one sync with a host. `send(request)` delivers the request and resolves
 * with the host's JSON response (encrypted HTTP in the apps, a direct call in
 * tests). Returns { sent, received, covers: { sent, received }, peer }.
 */
export async function syncWithHost(send, { hostId } = {}) {
  const me = await getDeviceInfo();
  const peers = await getPeers();
  const known = hostId ? peers[hostId] : null;

  // Take the "push" watermark before reading so edits made during the sync
  // are picked up next time rather than skipped.
  const pushStartedAt = new Date().toISOString();
  const outgoing = await getChangesSince(known?.pushedUpTo || null, { excludeFrom: known?.id });

  const requestId = newId();
  const response = await send({
    kind: 'records',
    protocol: SYNC_PROTOCOL,
    deviceId: me.id,
    deviceName: me.name,
    requestId,
    sentAt: new Date().toISOString(),
    since: known?.pulledUpTo || null,
    changes: outgoing,
  });
  checkAnswer(response, requestId);
  if (!isIso(response.now)) throw new Error('The other device sent an invalid answer.');

  const received = await applyRemoteChanges(response.changes, { from: response.deviceId });
  if (response.archiveKey) await receiveArchiveKey(response.archiveKey);
  const peer = await updatePeer(response.deviceId, {
    name: typeof response.deviceName === 'string' ? response.deviceName.slice(0, 40) : 'Computer',
    role: 'host',
    lastSyncAt: new Date().toISOString(),
    pushedUpTo: rewind(pushStartedAt), // our clock
    pulledUpTo: rewind(response.now), // host's clock
  });

  // Covers, only when one side lacks some. This also fills gaps left by an
  // earlier sync that stopped half-way, because both lists cover everything.
  // Covers are full-size originals, so they go in batches of COVER_BATCH_BYTES
  // each way until both sides have everything they can get.
  const hostMissing = new Set(Array.isArray(response.missingCovers) ? response.missingCovers : []);
  let give = await hasCovers([...hostMissing]).then((have) => [...have]);
  let want = await missingCoverRefs();
  const covers = { sent: 0, received: 0, full: false };
  const delivered = new Set();
  let batches = 0;
  // Fetch only while there's room under this device's limit; the rest load
  // from the computer when they're shown.
  const { limit } = await getCoverLimit();
  const roomLeft = async () => (Number.isFinite(limit) ? limit - (await getCoverUsage()).bytes : Infinity);
  const stopFetching = async () => {
    // The host sends at least one cover, so this can end up one cover over;
    // enforceCoverLimit() trims that after the sync.
    if (want.length && (await roomLeft()) < MIN_FETCH_ROOM) {
      want = [];
      covers.full = true;
    }
  };
  await stopFetching();
  while (give.length || want.length) {
    const batch = await getCovers(give, { maxBytes: COVER_BATCH_BYTES });
    const sending = new Set(batch.map((c) => c.hash));
    give = give.filter((h) => !sending.has(h));

    const coversId = newId();
    const answer = await send({
      kind: 'covers',
      protocol: SYNC_PROTOCOL,
      deviceId: me.id,
      requestId: coversId,
      sentAt: new Date().toISOString(),
      covers: batch,
      want,
      maxBytes: Math.max(1, Math.floor(Math.min(await roomLeft(), COVER_BATCH_BYTES))),
    });
    checkAnswer(answer, coversId);
    covers.sent += batch.length;
    sending.forEach((h) => delivered.add(h));

    const got = Array.isArray(answer.covers) ? answer.covers : [];
    try {
      // Not shown yet, so ranked below anything shown; among themselves the
      // first fetched (newest entries) rank highest and are dropped last.
      covers.received += await putCovers(got, { usedAt: 1_000_000 - batches });
      batches += 1;
    } catch (err) {
      // The device is fuller than it said: keep sending ours, stop fetching.
      if (!isQuotaError(err)) throw err;
      want = [];
      covers.full = true;
      continue;
    }
    const settled = new Set([...got.map((c) => c?.hash), ...(Array.isArray(answer.unknown) ? answer.unknown : [])]);
    const before = want.length;
    want = want.filter((h) => !settled.has(h));
    if (!batch.length && want.length === before) break; // the host can't help with the rest
    await stopFetching();
  }

  // Covers made here that the computer now has no longer need to stay here.
  // It lists every cover its entries use but lacks, so one not listed (or
  // just delivered) is there.
  const { pending } = await getCoverUsage();
  await markCoversOnHost(pending.filter((h) => !hostMissing.has(h) || delivered.has(h)));

  return {
    sent: countChanges(outgoing),
    received: (received.items || 0) + (received.history || 0),
    covers,
    peer,
  };
}

/**
 * Ask the host for a few covers right away (they're on screen but not on this
 * device). Returns { covers: [{ hash, data }], unknown: [hash] }; the caller
 * stores them.
 */
export async function fetchCoversFromHost(send, want) {
  const me = await getDeviceInfo();
  const requestId = newId();
  const answer = await send({
    kind: 'covers',
    protocol: SYNC_PROTOCOL,
    deviceId: me.id,
    requestId,
    sentAt: new Date().toISOString(),
    covers: [],
    want,
  });
  checkAnswer(answer, requestId);
  return {
    covers: Array.isArray(answer.covers) ? answer.covers : [],
    unknown: Array.isArray(answer.unknown) ? answer.unknown : [],
  };
}

// ---- pairing codes ----

/**
 * The QR code / manual code a host shows: everything a client needs to reach
 * it. Format: ayame-sync:<host>:<port>:<token>
 */
export function encodePairing({ host, port, token }) {
  return `ayame-sync:${host}:${port}:${token}`;
}

export function decodePairing(text) {
  // host is an IPv4 address or hostname (no colons, so the format stays unambiguous)
  const m = /^ayame-sync:([0-9A-Za-z.-]+):(\d{2,5}):([A-Za-z0-9_-]{16,})$/.exec((text || '').trim());
  if (!m) return null;
  return { host: m[1], port: Number(m[2]), token: m[3] };
}

// ---- the computer this device syncs with (client side) ----

const HOST_KEY = 'syncHost';

/** { host, port, token, peerId?, name? } or undefined */
export function getPairedHost() {
  return getMeta(HOST_KEY);
}

export function savePairedHost(pairing) {
  return setMeta(HOST_KEY, pairing);
}

export function clearPairedHost() {
  return setMeta(HOST_KEY, undefined);
}

/**
 * Sync with the paired computer using `makeTransport(pairing)`. Pass a
 * `pairing` to try a new code first; it is only saved if the sync succeeds.
 * When the saved address can't be reached, `findHost(pairing)` may find the
 * computer at a new one ({ host, port }), which is then saved.
 */
export async function syncWithPairedHost(makeTransport, pairing, { findHost } = {}) {
  let target = pairing || (await getPairedHost());
  if (!target) throw new Error('This device is not paired with a computer yet.');
  let result;
  try {
    result = await syncWithHost(makeTransport(target), { hostId: target.peerId });
  } catch (err) {
    if (pairing || !findHost || !err.unreachable) throw err;
    const found = await findHost(target);
    if (!found || (found.host === target.host && found.port === target.port)) throw err;
    target = { ...target, host: found.host, port: found.port };
    result = await syncWithHost(makeTransport(target), { hostId: target.peerId });
  }
  await savePairedHost({ host: target.host, port: target.port, token: target.token, peerId: result.peer.id, name: result.peer.name });
  return result;
}
