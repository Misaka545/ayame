import { describe, expect, it, vi } from 'vitest';

const meta = new Map();
vi.mock('./db', () => ({
  getMeta: vi.fn(async (k) => meta.get(k)),
  setMeta: vi.fn(async (k, v) => meta.set(k, v)),
}));
vi.mock('./platform', () => ({ isNativeApp: () => true, isDesktopApp: () => false }));
const request = vi.fn();
vi.mock('@capacitor/core', () => ({ CapacitorHttp: { request: (...a) => request(...a) }, registerPlugin: () => ({}) }));

const { checkForUpdate, isNewer, newerRelease, parseVersion, releaseFromAddress, currentVersion } = await import('./updates');

describe('parseVersion', () => {
  it('reads tags and plain versions', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('0.10.0-beta.1')).toEqual([0, 10, 0]);
    expect(parseVersion('nightly')).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
  });
});

describe('isNewer', () => {
  it('compares each part as a number', () => {
    expect(isNewer('0.10.0', '0.9.9')).toBe(true);
    expect(isNewer('v1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.3.1', '0.3.1')).toBe(false);
    expect(isNewer('0.3.0', '0.3.1')).toBe(false);
    expect(isNewer('junk', '0.1.0')).toBe(false);
  });
});

describe('newerRelease', () => {
  it('only offers a release newer than this app', () => {
    const [major, minor, patch] = parseVersion(currentVersion);
    const next = `${major}.${minor}.${patch + 1}`;
    expect(newerRelease({ latest: { version: next, url: 'u' } })).toEqual({ version: next, url: 'u' });
    expect(newerRelease({ latest: { version: currentVersion, url: 'u' } })).toBeNull();
    expect(newerRelease({ latest: null })).toBeNull();
  });
});

describe('releaseFromAddress', () => {
  it('reads the version from a release page address', () => {
    const url = 'https://github.com/Misaka545/ayame/releases/tag/v1.2.3';
    expect(releaseFromAddress(url)).toEqual({ version: '1.2.3', url });
    expect(releaseFromAddress('https://github.com/Misaka545/ayame/releases')).toBeNull();
    expect(releaseFromAddress('https://github.com/Misaka545/ayame/releases/tag/nightly')).toBeNull();
    expect(releaseFromAddress(null)).toBeNull();
  });
});

describe('checkForUpdate on Android', () => {
  it('asks github.com without following the redirect, and keeps what it says', async () => {
    meta.clear();
    request.mockResolvedValueOnce({
      status: 302,
      headers: { Location: 'https://github.com/Misaka545/ayame/releases/tag/v9.0.0' },
      url: 'https://github.com/Misaka545/ayame/releases/latest',
    });
    const state = await checkForUpdate({ force: true });
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://github.com/Misaka545/ayame/releases/latest',
      method: 'HEAD',
      disableRedirects: true,
    }));
    expect(state.latest).toEqual({ version: '9.0.0', url: 'https://github.com/Misaka545/ayame/releases/tag/v9.0.0' });
    expect(newerRelease(state)).toEqual(state.latest);
  });

  it('waits a few hours when GitHub asks to slow down', async () => {
    meta.clear();
    request.mockResolvedValueOnce({ status: 429, headers: {}, url: '' });
    await expect(checkForUpdate({ force: true })).rejects.toMatchObject({ busy: true });
    const { checkedAt } = meta.get('updateCheck');
    expect(checkedAt).toBeLessThan(Date.now());
    expect(await checkForUpdate()).toBeNull(); // not again right away
  });
});
