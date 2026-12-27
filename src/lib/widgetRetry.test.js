import { expect, it, vi } from 'vitest';

const update = vi.fn(async () => {});
const widgetCover = vi.fn();
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ update }) }));
vi.mock('./platform', () => ({ isNativeApp: () => true }));
vi.mock('./widgetCovers', () => ({ coverKey: (i) => i.coverUrl || '', widgetCover }));

const { updateHomeWidget } = await import('./homeWidget');

it('tries a cover again after it failed, then leaves the widget alone', async () => {
  const items = [{ id: 1, title: 'A', type: 'anime', status: 'watching', current: 1, coverUrl: 'https://x/a.jpg' }];
  widgetCover.mockResolvedValueOnce(null).mockResolvedValue('jpeg');
  await updateHomeWidget(items);
  await updateHomeWidget(items);
  await updateHomeWidget(items);
  expect(update.mock.calls.map(([c]) => c.covers)).toEqual([{ 1: '' }, { 1: 'jpeg' }]);
});
