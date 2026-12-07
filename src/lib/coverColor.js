// Pick a representative colour from a cover image, for tinting the media
// view header. Runs on a tiny canvas, caches per URL, and fails quietly
// (e.g. a remote image without CORS headers) by returning null.
import { useEffect, useState } from 'react';

const cache = new Map(); // key (cover hash or web URL) -> [r, g, b] | null
const MAX_CACHED = 200;

function remember(key, rgb) {
  cache.set(key, rgb);
  if (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value);
}

function extract(img) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  // Weight pixels by saturation so a colourful cover isn't averaged into
  // mud by its white/black areas; fall back to a plain average if grey.
  let r = 0, g = 0, b = 0, w = 0;
  let ar = 0, ag = 0, ab = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    const pr = data[i], pg = data[i + 1], pb = data[i + 2];
    const max = Math.max(pr, pg, pb);
    const min = Math.min(pr, pg, pb);
    const light = (max + min) / 2;
    ar += pr; ag += pg; ab += pb; n += 1;
    if (light < 28 || light > 235) continue;
    const sat = max === 0 ? 0 : (max - min) / max;
    const weight = sat * sat + 0.02;
    r += pr * weight; g += pg * weight; b += pb * weight; w += weight;
  }
  if (w > 0.5) return [r / w, g / w, b / w].map(Math.round);
  if (n > 0) return [ar / n, ag / n, ab / n].map(Math.round);
  return null;
}

function load(url) {
  return new Promise((resolve) => {
    const img = new Image();
    if (!url.startsWith('data:') && !url.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        resolve(extract(img));
      } catch {
        resolve(null); // canvas tainted (no CORS) or unsupported
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * [r, g, b] of the cover's dominant colour, or null while loading / unknown.
 * `src` is what to read (it may be a short-lived object URL); `key` names the
 * cover for the cache (its hash or web URL).
 */
export function useCoverColor(src, key = src) {
  const [result, setResult] = useState(() => (key && cache.has(key) ? { key, rgb: cache.get(key) } : null));

  useEffect(() => {
    if (!src || !key || cache.has(key)) return;
    let alive = true;
    load(src).then((rgb) => {
      remember(key, rgb);
      if (alive) setResult({ key, rgb });
    });
    return () => {
      alive = false;
    };
  }, [src, key]);

  if (!key) return null;
  if (cache.has(key)) return cache.get(key);
  return result?.key === key ? result.rgb : null;
}
