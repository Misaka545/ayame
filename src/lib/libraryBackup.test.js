import { describe, expect, it } from 'vitest';
import { openLibrary, sealLibrary } from './libraryBackup';

const key = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

describe('library snapshots', () => {
  it('round-trip through encryption and compression', async () => {
    const k = await key();
    const backup = { app: 'ayame', version: 2, items: [{ id: 1, title: 'Frieren' }], history: [] };
    const sealed = await sealLibrary(k, backup);
    expect(sealed[0]).toBe(1);
    expect(new TextDecoder().decode(sealed)).not.toContain('Frieren');
    expect(await openLibrary(k, sealed)).toEqual(backup);
  });

  it('refuse the wrong key', async () => {
    const sealed = await sealLibrary(await key(), { app: 'ayame', items: [] });
    await expect(openLibrary(await key(), sealed)).rejects.toThrow(/recovery key/);
  });
});
