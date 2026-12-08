// The few Google Drive calls the cover archive needs, all inside the app's
// hidden appDataFolder.
//
// On Android, fetch is routed through native HTTP (CapacitorHttp, which the
// LAN sync needs); Drive is called with the WebView's own fetch instead, so
// binary uploads and downloads aren't converted. Google's APIs allow that
// (CORS) with a bearer token.
import { dropAccessToken, getAccessToken } from './googleAuth';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
// Drive's multipart upload takes files up to 5 MB; bigger ones are resumable.
const MULTIPART_MAX = 5 * 1024 * 1024;

const webFetch = (...args) => (window.CapacitorWebFetch || window.fetch)(...args);

async function call(url, options = {}, retried = false) {
  const token = await getAccessToken();
  let res;
  try {
    res = await webFetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` } });
  } catch {
    throw new Error('Can’t reach Google Drive. Check your internet connection.');
  }
  if (res.status === 401 && !retried) {
    dropAccessToken();
    return call(url, options, true);
  }
  if (!res.ok) {
    let reason = '';
    try {
      reason = (await res.json())?.error?.errors?.[0]?.reason || '';
    } catch {
      // not JSON
    }
    if (reason === 'storageQuotaExceeded') throw new Error('Your Google Drive is full.');
    throw new Error(`Google Drive answered ${res.status}${reason ? ` (${reason})` : ''}.`);
  }
  return res;
}

/** Every file Ayame has in Drive: Map name -> { id, size }. */
export async function listFiles() {
  const files = new Map();
  let pageToken = '';
  do {
    const q = new URLSearchParams({
      spaces: 'appDataFolder',
      fields: 'nextPageToken,files(id,name,size)',
      pageSize: '1000',
    });
    if (pageToken) q.set('pageToken', pageToken);
    const json = await (await call(`${API}/files?${q}`)).json();
    for (const f of json.files || []) files.set(f.name, { id: f.id, size: Number(f.size) || 0 });
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return files;
}

/** Upload `bytes` (Uint8Array) as a new file called `name`. */
export async function uploadFile(name, bytes) {
  const metadata = JSON.stringify({ name, parents: ['appDataFolder'] });
  if (bytes.byteLength <= MULTIPART_MAX) {
    const boundary = `ayame${Math.random().toString(36).slice(2)}`;
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
      bytes,
      `\r\n--${boundary}--`,
    ]);
    await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    return;
  }
  const start = await call(`${UPLOAD}/files?uploadType=resumable&fields=id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/octet-stream',
      'X-Upload-Content-Length': String(bytes.byteLength),
    },
    body: metadata,
  });
  const session = start.headers.get('Location');
  if (!session) throw new Error('Google Drive didn’t start the upload.');
  const res = await webFetch(session, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: bytes });
  if (!res.ok) throw new Error(`Google Drive answered ${res.status}.`);
}

/** Replace the contents of file `id` (small files only, under 5 MB). */
export async function updateFile(id, bytes) {
  if (bytes.byteLength > MULTIPART_MAX) {
    throw new Error('Too large to replace in one upload.');
  }
  await call(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes,
  });
}

export async function deleteFile(id) {
  await call(`${API}/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** A file's contents as a Uint8Array. */
export async function downloadFile(id) {
  const res = await call(`${API}/files/${encodeURIComponent(id)}?alt=media`);
  return new Uint8Array(await res.arrayBuffer());
}

/** { email, usage, limit } of the Drive Ayame is connected to (limit null if unlimited). */
export async function getDriveInfo() {
  const json = await (await call(`${API}/about?fields=user(emailAddress),storageQuota(limit,usage)`)).json();
  const q = json.storageQuota || {};
  return {
    email: json.user?.emailAddress || '',
    usage: q.usage != null ? Number(q.usage) : null,
    limit: q.limit != null ? Number(q.limit) : null,
  };
}
