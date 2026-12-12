import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyRemoteChanges, deleteHistory, deleteItem, getAllHistory, getAllItems, getChangesSince, putHistory, putItem,
  selectDatabase,
} from './db';

let n = 0;
beforeEach(async () => {
  await selectDatabase(`db-test-${n++}`); // a fresh database for each test
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-01T10:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const later = (ms) => vi.setSystemTime(new Date(Date.now() + ms));
const item = (o = {}) => ({ id: 'a', title: 'Show', type: 'anime', status: 'watching', current: 1, ...o });

describe('local writes', () => {
  it('stamps updatedAt and changedAt, and hands peers neither bookkeeping field', async () => {
    await putItem(item());
    const [stored] = await getAllItems();
    expect(stored.updatedAt).toBe('2026-03-01T10:00:00.000Z');
    expect(stored.changedAt).toBe(stored.updatedAt);
    const { items } = await getChangesSince(null);
    expect(items).toHaveLength(1);
    expect(items[0]).not.toHaveProperty('changedAt');
    expect(items[0]).not.toHaveProperty('receivedFrom');
  });

  it('keeps a tombstone for a deleted entry so peers hear about it', async () => {
    await putItem(item());
    later(1000);
    await deleteItem('a');
    expect(await getAllItems()).toEqual([]);
    const { items } = await getChangesSince(null);
    expect(items).toEqual([{ id: 'a', deletedAt: '2026-03-01T10:00:01.000Z', updatedAt: '2026-03-01T10:00:01.000Z' }]);
  });

  it('keeps the entry id on a deleted history record', async () => {
    const id = await putHistory({ itemId: 'a', from: 1, to: 2, at: new Date().toISOString() });
    await deleteHistory(id);
    expect(await getAllHistory()).toEqual([]);
    const { history } = await getChangesSince(null);
    expect(history[0]).toMatchObject({ id, itemId: 'a', deletedAt: expect.any(String) });
  });

  it('lists only what changed after a watermark', async () => {
    await putItem(item({ id: 'old' }));
    const mark = new Date().toISOString();
    later(1000);
    await putItem(item({ id: 'new' }));
    const { items } = await getChangesSince(mark);
    expect(items.map((i) => i.id)).toEqual(['new']);
  });
});

describe('applyRemoteChanges', () => {
  it('takes a newer version and ignores an older one', async () => {
    await putItem(item({ current: 5 })); // updatedAt 10:00:00
    const older = { ...item({ current: 2 }), updatedAt: '2026-03-01T09:00:00.000Z' };
    expect(await applyRemoteChanges({ items: [older] }, { from: 'peer' })).toEqual({ items: 0, history: 0 });
    expect((await getAllItems())[0].current).toBe(5);

    const newer = { ...item({ current: 9 }), updatedAt: '2026-03-01T11:00:00.000Z' };
    expect(await applyRemoteChanges({ items: [newer] }, { from: 'peer' })).toEqual({ items: 1, history: 0 });
    expect((await getAllItems())[0]).toMatchObject({ current: 9, receivedFrom: 'peer' });
  });

  it('lets a delete win a tie, the same way on every device', async () => {
    await putItem(item());
    const [stored] = await getAllItems();
    const tomb = { id: 'a', deletedAt: stored.updatedAt, updatedAt: stored.updatedAt };
    await applyRemoteChanges({ items: [tomb] }, { from: 'peer' });
    expect(await getAllItems()).toEqual([]);
  });

  it('does not send a version back to the device it came from', async () => {
    const remote = { ...item(), updatedAt: '2026-03-01T11:00:00.000Z' };
    await applyRemoteChanges({ items: [remote] }, { from: 'peer' });
    expect((await getChangesSince(null, { excludeFrom: 'peer' })).items).toEqual([]);
    expect((await getChangesSince(null, { excludeFrom: 'other' })).items).toHaveLength(1);
  });

  it('skips malformed records instead of failing the sync', async () => {
    const changes = {
      items: [
        null,
        'text',
        { title: 'no id' },
        { id: '', updatedAt: '2026-03-01T11:00:00.000Z' },
        { id: 'x'.repeat(201), updatedAt: '2026-03-01T11:00:00.000Z' },
        { id: 'bad-time', updatedAt: 12345 },
        { ...item({ id: 'ok' }), updatedAt: '2026-03-01T11:00:00.000Z' },
      ],
      history: 'not a list',
    };
    expect(await applyRemoteChanges(changes, { from: 'peer' })).toEqual({ items: 1, history: 0 });
    expect((await getAllItems()).map((i) => i.id)).toEqual(['ok']);
  });

  it('a local edit after receiving makes the record ours to send again', async () => {
    await applyRemoteChanges({ items: [{ ...item(), updatedAt: '2026-03-01T09:30:00.000Z' }] }, { from: 'peer' });
    later(1000);
    const [stored] = await getAllItems();
    await putItem({ ...stored, current: 2 });
    const { items } = await getChangesSince(null, { excludeFrom: 'peer' });
    expect(items).toHaveLength(1);
    expect(items[0].current).toBe(2);
  });
});
