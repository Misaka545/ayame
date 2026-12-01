// Custom covers are stored as Blobs (the browser keeps big ones on disk and
// shows them through object URLs, so they don't sit in the page's memory).
// They travel between devices and in backups as base64 data: URLs, and are
// identified by the SHA-256 of that text. These helpers convert between the
// two so a cover always has the same text, and so the same hash, everywhere.
import { sha256Hex } from './sha256';

const DATA_URL = /^data:([^;,]*)((?:;[^;,]*)*),(.*)$/s;

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * A data: URL as { blob, text, hash }, where `text` is its canonical form
 * (data:<type>;base64,<…>). Synchronous, so it also works inside an
 * IndexedDB upgrade. Returns null for anything that isn't an image.
 */
export function coverFromDataUrl(dataUrl) {
  const m = typeof dataUrl === 'string' ? DATA_URL.exec(dataUrl) : null;
  if (!m) return null;
  const type = m[1].toLowerCase();
  if (!type.startsWith('image/')) return null;
  let bytes;
  if (/;base64/i.test(m[2])) {
    const binary = atob(m[3]);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(m[3]));
  }
  const text = `data:${type};base64,${bytesToBase64(bytes)}`;
  return { blob: new Blob([bytes], { type }), text, hash: sha256Hex(text) };
}

/** A stored cover Blob back as its canonical data: URL. */
export async function dataUrlFromBlob(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return `data:${blob.type};base64,${bytesToBase64(bytes)}`;
}
