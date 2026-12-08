import { describe, expect, it } from 'vitest';
import { applyWidgetSteps, widgetEntries } from './homeWidget';

describe('widgetEntries', () => {
  it('lists entries in progress, most recently updated first', () => {
    const items = [
      { id: 1, title: 'Old', status: 'watching', type: 'anime', current: 2, total: 12, updatedAt: '2026-01-01' },
      { id: 2, title: 'Planned', status: 'planned', type: 'anime', updatedAt: '2026-03-01' },
      { id: 3, title: 'New', status: 'watching', type: 'manga', current: 50, ongoing: true, released: 60, updatedAt: '2026-02-01' },
    ];
    expect(widgetEntries(items)).toEqual([
      { id: '3', title: 'New', current: 50, total: 0, released: 60, unit: 'ch' },
      { id: '1', title: 'Old', current: 2, total: 12, released: 0, unit: 'ep' },
    ]);
  });
});

describe('applyWidgetSteps', () => {
  it('adds the taps, capped at the total', () => {
    expect(applyWidgetSteps({ id: 1, current: 10, total: 12 }, 5).current).toBe(12);
    expect(applyWidgetSteps({ id: 1, current: 12, total: 12 }, 1)).toBeNull();
  });

  it('raises "out so far" when counting past it', () => {
    expect(applyWidgetSteps({ id: 1, current: 9, ongoing: true, released: 9 }, 2)).toMatchObject({ current: 11, released: 11 });
  });
});
