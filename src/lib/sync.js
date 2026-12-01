// Peer-to-peer sync over the local network (no cloud).
//
// One device (the desktop app) acts as host; others connect to it with the
// address + one-time token shown in its pairing QR code. A sync is a single
// exchange: the client sends what changed since its last push and asks for
// what changed on the host since its last pull. Both sides merge with
// last-writer-wins (see applyRemoteChanges in db.js).
//
// Watermarks are kept per peer and per direction, each in the clock of the
// device that produced the changes, so clock differences between devices
// don't lose updates.

import { applyRemoteChanges, getChangesSince, getMeta, newId, setMeta } from './db';

export const SYNC_PROTOCOL = 1;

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
 * Handle one sync request from a client (called by the desktop's LAN server
 * bridge after it has checked the pairing token).
 * request: { protocol, deviceId, deviceName, sentAt, since, changes }
 */
export async function handleSyncRequest(request) {
  if (request?.protocol !== SYNC_PROTOCOL) {
    return { error: 'Incompatible app versions. Update Ayame on both devices.' };
  }
  const { deviceId } = request;
  if (typeof deviceId !== 'string' || !deviceId || deviceId.length > 100) {
    return { error: 'The other device sent an invalid request.' };
  }
  // Checked before merging anything: wrong timestamps can't be taken back.
  const skew = clockSkewError(request.sentAt);
  if (skew) return { error: skew };
  const startedAt = new Date().toISOString();
  const me = await getDeviceInfo();
  const received = await applyRemoteChanges(request.changes, { from: deviceId });
  // Everything that changed here since the client's last pull, except the
  // versions the client itself sent us.
  const changes = await getChangesSince(isIso(request.since) ? request.since : null, { excludeFrom: deviceId });
  await updatePeer(deviceId, {
    name: typeof request.deviceName === 'string' ? request.deviceName.slice(0, 40) : 'Device',
    lastSyncAt: startedAt,
    role: 'client',
  });
  return {
    protocol: SYNC_PROTOCOL,
    deviceId: me.id,
    deviceName: me.name,
    now: startedAt,
    changes,
    received,
  };
}

// ---- client side ----

/**
 * Run one sync with a host. `send(request)` delivers the request and resolves
 * with the host's JSON response (HTTP in the apps, direct call in tests).
 * Returns { sent, received, peer }.
 */
export async function syncWithHost(send, { hostId } = {}) {
  const me = await getDeviceInfo();
  const peers = await getPeers();
  const known = hostId ? peers[hostId] : null;

  // Take the "push" watermark before reading so edits made during the sync
  // are picked up next time rather than skipped.
  const pushStartedAt = new Date().toISOString();
  const outgoing = await getChangesSince(known?.pushedUpTo || null, { excludeFrom: known?.id });

  const response = await send({
    protocol: SYNC_PROTOCOL,
    deviceId: me.id,
    deviceName: me.name,
    sentAt: new Date().toISOString(),
    since: known?.pulledUpTo || null,
    changes: outgoing,
  });

  if (!response || response.error) {
    throw new Error(response?.error || 'The other device did not answer.');
  }
  if (response.protocol !== SYNC_PROTOCOL) {
    throw new Error('Incompatible app versions. Update Ayame on both devices.');
  }
  if (typeof response.deviceId !== 'string' || !response.deviceId || !isIso(response.now)) {
    throw new Error('The other device sent an invalid answer.');
  }

  const received = await applyRemoteChanges(response.changes, { from: response.deviceId });
  const peer = await updatePeer(response.deviceId, {
    name: typeof response.deviceName === 'string' ? response.deviceName.slice(0, 40) : 'Computer',
    role: 'host',
    lastSyncAt: new Date().toISOString(),
    pushedUpTo: rewind(pushStartedAt), // our clock
    pulledUpTo: rewind(response.now), // host's clock
  });

  return { sent: countChanges(outgoing), received: (received.items || 0) + (received.history || 0), peer };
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
 */
export async function syncWithPairedHost(makeTransport, pairing) {
  const target = pairing || (await getPairedHost());
  if (!target) throw new Error('This device is not paired with a computer yet.');
  const result = await syncWithHost(makeTransport(target), { hostId: target.peerId });
  await savePairedHost({ host: target.host, port: target.port, token: target.token, peerId: result.peer.id, name: result.peer.name });
  return result;
}
