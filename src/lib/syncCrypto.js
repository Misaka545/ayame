// End-to-end encryption for LAN sync.
//
// The pairing code (shown as a QR code, never sent over the network) is the
// shared secret. Both sides derive an AES-256-GCM key from it with HKDF, and
// every request and response travels as { v, iv, data } (base64). Anyone
// watching the Wi-Fi sees neither the code nor the library, and a forged or
// altered message fails to decrypt. Requests and responses use different
// associated data, so one can't be passed off as the other.
//
// Must match desktop/synccrypto.go byte for byte.

export const ENVELOPE_VERSION = 2;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const HKDF_SALT = encoder.encode('ayame-sync');
const HKDF_INFO = encoder.encode('ayame-sync v2 aes-256-gcm');
export const AAD_REQUEST = encoder.encode('ayame-sync:request');
export const AAD_RESPONSE = encoder.encode('ayame-sync:response');

function subtle() {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Syncing needs a secure page. Use the Ayame app, or open this page from localhost.');
  return s;
}

const keys = new Map(); // pairing code -> Promise<CryptoKey>

export function deriveSyncKey(token) {
  if (!keys.has(token)) {
    const key = (async () => {
      const base = await subtle().importKey('raw', encoder.encode(token), 'HKDF', false, ['deriveKey']);
      return subtle().deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: HKDF_SALT, info: HKDF_INFO },
        base,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
    })();
    key.catch(() => keys.delete(token));
    keys.set(token, key);
  }
  return keys.get(token);
}

// base64 that copes with multi-megabyte payloads (covers on a first sync)
function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Encrypt a JSON value. `iv` is only passed by tests. */
export async function seal(token, value, aad, iv = globalThis.crypto.getRandomValues(new Uint8Array(12))) {
  const key = await deriveSyncKey(token);
  const plaintext = encoder.encode(JSON.stringify(value));
  const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plaintext);
  return { v: ENVELOPE_VERSION, iv: toBase64(iv), data: toBase64(new Uint8Array(ciphertext)) };
}

/** Decrypt an envelope from seal(); throws if it was not made with this code. */
export async function open(token, envelope, aad) {
  if (!envelope || envelope.v !== ENVELOPE_VERSION || typeof envelope.iv !== 'string' || typeof envelope.data !== 'string') {
    throw new Error('Not an encrypted sync message.');
  }
  const key = await deriveSyncKey(token);
  const plaintext = await subtle().decrypt(
    { name: 'AES-GCM', iv: fromBase64(envelope.iv), additionalData: aad },
    key,
    fromBase64(envelope.data)
  );
  return JSON.parse(decoder.decode(plaintext));
}
