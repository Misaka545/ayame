// How much space custom covers may take on this device.
//
// Every device syncs every entry, but covers are full-size images and a
// library's covers can outgrow a phone. So each device has its own limit
// (kept in this device's meta store, never synced). The computer is the
// hub and keeps every cover; a phone keeps what fits and loads the rest from
// the computer when they're shown (coverCache.js).
import { getCoverUsage, getMeta, getStorageInfo, setMeta } from './db';

const SETTING_KEY = 'coverLimit';

// Always leave this much of the device's space free for everything else.
export const RESERVE_BYTES = 512 * 1024 * 1024;

export const LIMIT_MODES = ['all', 'custom'];

/**
 * { mode: 'all' | 'custom', bytes? } for this device. 'all' (the default) has
 * no cap of its own: covers fill the device's free space, less the reserve.
 * (Older versions also had 'auto', half of that; it now reads as 'all'.)
 */
export async function getCoverLimitSetting() {
  const saved = await getMeta(SETTING_KEY);
  if (saved && LIMIT_MODES.includes(saved.mode)) return saved;
  return { mode: 'all' };
}

export function saveCoverLimitSetting(setting) {
  const mode = LIMIT_MODES.includes(setting?.mode) ? setting.mode : 'all';
  const bytes = mode === 'custom' && Number.isFinite(setting.bytes) && setting.bytes > 0 ? setting.bytes : undefined;
  return setMeta(SETTING_KEY, bytes ? { mode, bytes } : { mode });
}

/**
 * The limit for this device and what it's based on.
 * `room`: the most covers could ever take here, which is what they use now
 * plus the free space, less a reserve. It stays put as covers come and go, so
 * the limit doesn't shrink while covers fill it.
 * - all: all of it
 * - custom: the chosen size (never more than the room)
 * `hub` (the computer): no limit, it keeps every cover for the others.
 * Returns { setting, limit, room, used, hub }, with Infinity for "no limit"
 * (also when the device won't say how much space it has).
 */
export async function getCoverLimit({ hub = false } = {}) {
  const [setting, usage, storage] = await Promise.all([getCoverLimitSetting(), getCoverUsage(), getStorageInfo()]);
  const free = storage.quota != null && storage.usage != null ? Math.max(0, storage.quota - storage.usage) : null;
  const room = free == null ? Infinity : Math.max(0, usage.bytes + free - RESERVE_BYTES);
  let limit;
  if (hub) limit = Infinity;
  else if (setting.mode === 'custom') limit = Math.min(setting.bytes, room);
  else limit = room;
  return { setting, limit, room, used: usage.bytes, pending: usage.pending.length, hub };
}
