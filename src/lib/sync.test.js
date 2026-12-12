// Two devices in one test: each has its own database, and the "network"
// switches between them and passes messages through JSON, like the apps do.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  deleteItem, getAllHistory, getAllItems, putHistory, putItem, selectDatabase,
} from './db';
import { handleSyncRequest, syncWithHost } from './sync';

let n = 0;
let phone;
let computer;

const on = (name) => selectDatabase(name);
const wire = (value) => JSON.parse(JSON.stringify(value));

/** What the computer's LAN server does with a request, as a function. */
const sendToComputer = (patch = (r) => r) => async (request) => {
  await on(computer);
  try {
    return wire(await handleSyncRequest(patch(wire(request))));
  } finally {
    await on(phone);
  }
};

// Like syncWithPairedHost: after the first sync the phone knows the
// computer's id, which is what its watermarks are kept under.
let hostId;
async function sync(patch) {
  await on(phone);
  const result = await syncWithHost(sendToComputer(patch), { hostId });
  hostId = result.peer.id;
  return result;
}

async function itemsOn(device) {
  await on(device);
  const items = await getAllItems();
  return items.map(({ id, title, current }) => ({ id, title, current })).sort((a, b) => a.id.localeCompare(b.id));
}

beforeEach(() => {
  n += 1;
  phone = `phone-${n}`;
  hostId = undefined;
  computer = `computer-${n}`;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-01T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const later = (ms) => vi.setSystemTime(new Date(Date.now() + ms));
const item = (id, o = {}) => ({ id, title: id, type: 'anime', status: 'watching', current: 1, ...o });

describe('sync between a phone and the computer', () => {
  it('brings new entries across both ways', async () => {
    await on(phone);
    await putItem(item('from-phone'));
    await on(computer);
    await putItem(item('from-computer'));

    const result = await sync();
    expect(result).toMatchObject({ sent: 1, received: 1 });
    const both = [{ id: 'from-computer', title: 'from-computer', current: 1 }, { id: 'from-phone', title: 'from-phone', current: 1 }];
    expect(await itemsOn(phone)).toEqual(both);
    expect(await itemsOn(computer)).toEqual(both);
  });

  it('sends nothing the second time when nothing changed', async () => {
    await on(phone);
    await putItem(item('a'));
    // Records changed in the 10 s before a sync are sent again next time
    // (harmless), in case one was being written while the sync read.
    later(20_000);
    await sync();
    later(60_000);
    expect(await sync()).toMatchObject({ sent: 0, received: 0 });
  });

  it('keeps the newest edit when both devices changed the same entry', async () => {
    await on(phone);
    await putItem(item('a'));
    await sync();

    later(60_000);
    await on(phone);
    await putItem(item('a', { current: 3 })); // older edit
    later(60_000);
    await on(computer);
    await putItem(item('a', { current: 7 })); // newer edit

    later(60_000);
    await sync();
    expect(await itemsOn(phone)).toEqual([{ id: 'a', title: 'a', current: 7 }]);
    expect(await itemsOn(computer)).toEqual([{ id: 'a', title: 'a', current: 7 }]);
  });

  it('carries a delete across, and the entry stays deleted', async () => {
    await on(phone);
    await putItem(item('a'));
    await sync();

    later(60_000);
    await on(phone);
    await deleteItem('a');
    later(60_000);
    await sync();
    expect(await itemsOn(computer)).toEqual([]);

    later(60_000);
    await sync(); // a later sync doesn't bring it back
    expect(await itemsOn(phone)).toEqual([]);
    expect(await itemsOn(computer)).toEqual([]);
  });

  it('a delete loses to an edit made after it', async () => {
    await on(phone);
    await putItem(item('a'));
    await sync();

    later(60_000);
    await on(phone);
    await deleteItem('a');
    later(60_000);
    await on(computer);
    await putItem(item('a', { current: 4 }));

    later(60_000);
    await sync();
    expect(await itemsOn(phone)).toEqual([{ id: 'a', title: 'a', current: 4 }]);
  });

  it('syncs progress history', async () => {
    await on(phone);
    await putItem(item('a', { current: 2 }));
    await putHistory({ itemId: 'a', from: 1, to: 2, at: new Date().toISOString() });
    await sync();
    await on(computer);
    expect((await getAllHistory()).map(({ itemId, from, to }) => ({ itemId, from, to }))).toEqual([{ itemId: 'a', from: 1, to: 2 }]);
  });

  it('picks up an edit made on the computer between two syncs', async () => {
    await on(phone);
    await putItem(item('a'));
    await sync();

    later(60_000);
    await on(computer);
    await putItem(item('b'));
    later(60_000);
    expect(await sync()).toMatchObject({ received: 1 });
    expect((await itemsOn(phone)).map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('clocks that differ a little', () => {
  // The computer's clock runs 4 minutes behind the phone's (still allowed).
  const SKEW = -4 * 60_000;
  const atComputerTime = async (fn) => {
    vi.setSystemTime(new Date(Date.now() + SKEW));
    try {
      return await fn();
    } finally {
      vi.setSystemTime(new Date(Date.now() - SKEW));
    }
  };
  const skewedComputer = async (request) => {
    await on(computer);
    try {
      return wire(await atComputerTime(() => handleSyncRequest(wire(request))));
    } finally {
      await on(phone);
    }
  };

  it('loses no edit made on the slower device', async () => {
    await on(phone);
    await putItem(item('a'));
    later(30_000);
    hostId = (await syncWithHost(skewedComputer)).peer.id;

    // An edit on the computer, stamped by its slow clock: earlier than the
    // phone's last sync by the phone's clock, but after it by the computer's.
    later(60_000);
    await on(computer);
    await atComputerTime(() => putItem(item('b')));

    later(60_000);
    await on(phone);
    expect(await syncWithHost(skewedComputer, { hostId })).toMatchObject({ received: 1 });
    expect((await itemsOn(phone)).map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('the overlap window', () => {
  it('sends a record changed just before a sync once more, and nothing after that', async () => {
    await on(phone);
    await putItem(item('a'));
    await sync();
    later(60_000);
    expect(await sync()).toMatchObject({ sent: 1 }); // within the 10 s window last time
    later(60_000);
    expect(await sync()).toMatchObject({ sent: 0, received: 0 });
    expect(await itemsOn(computer)).toEqual([{ id: 'a', title: 'a', current: 1 }]);
  });
});

describe('refused syncs change nothing', () => {
  it('refuses a phone whose clock is far off', async () => {
    await on(phone);
    await putItem(item('a'));
    const skewed = (r) => ({ ...r, sentAt: new Date(Date.now() + 60 * 60_000).toISOString() });
    await expect(sync(skewed)).rejects.toThrow(/clock is 60 minutes ahead/);
    expect(await itemsOn(computer)).toEqual([]);
  });

  it('refuses another sync protocol', async () => {
    const old = (r) => ({ ...r, protocol: 1 });
    await expect(sync(old)).rejects.toThrow(/Update Ayame on both devices/);
  });

  it('rejects an answer meant for another request', async () => {
    await on(phone);
    const replay = async (request) => ({ ...(await sendToComputer()(request)), requestId: 'something-else' });
    await expect(syncWithHost(replay)).rejects.toThrow(/different request/);
  });
});
