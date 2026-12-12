import { describe, expect, it, vi } from 'vitest';

vi.mock('./db', () => ({ getMeta: vi.fn(), setMeta: vi.fn() }));
vi.mock('./platform', () => ({ isNativeApp: () => true }));

const { isNewer, newerRelease, parseVersion, currentVersion } = await import('./updates');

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
