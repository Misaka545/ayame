// Cover thumbnails for the Android home-screen widget. The widget can't load
// covers itself (custom ones live in IndexedDB), so the app draws each one
// small and hands it over as JPEG (HomeWidgetPlugin.update).
import { getCoverBlob } from './db';
import { isCoverHash } from './sha256';
import { anilistCoverSize } from './anilist';
import { openLibraryCoverSize } from './openLibrary';

// Covers are about 2:3; this is sharp in the grid's bigger cells too
const WIDTH = 160;
const HEIGHT = 228;

/** What a thumbnail is made from, to tell when it has to be made again. */
export const coverKey = (item) => item?.coverUrl || (isCoverHash(item?.coverRef) ? item.coverRef : '');

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Cover did not load'));
    img.src = src;
  });
}

// Fetched rather than loaded into an <img crossorigin>: the browser may hold
// the same image from a card without CORS headers and refuse it. On Android
// fetch goes through CapacitorHttp, which doesn't need CORS at all.
async function remoteImage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Cover answered ${res.status}`);
  return createImageBitmap(await res.blob());
}

async function coverImage(item) {
  if (item.coverUrl?.startsWith('data:')) return loadImage(item.coverUrl);
  if (item.coverUrl) return remoteImage(openLibraryCoverSize(anilistCoverSize(item.coverUrl, 'medium'), 'M'));
  if (!isCoverHash(item.coverRef)) return null;
  const blob = await getCoverBlob(item.coverRef);
  if (!blob) throw new Error('Cover is not on this device yet');
  return createImageBitmap(blob);
}

/**
 * The entry's cover as a small base64 JPEG, '' when it has none, or null when
 * it couldn't be loaded just now (offline, or not synced here yet).
 */
export async function widgetCover(item) {
  try {
    const image = await coverImage(item);
    if (!image) return '';
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    // Fill the frame, cropping the overflow evenly
    const scale = Math.max(WIDTH / image.width, HEIGHT / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
    image.close?.();
    return canvas.toDataURL('image/jpeg', 0.82).split(',')[1] || '';
  } catch {
    return null;
  }
}
