// Screenshots of the Android app's main screens, compared with the last
// approved set, to catch layout regressions (clipped text, overflowing cards).
//
//   npm run screens            capture and compare with screenshots/baseline
//   npm run screens -- --update  capture and make these the new baseline
//
// Needs a running emulator (or a phone with USB debugging) with a debug build
// of Ayame installed (`npm run android:build`, then `adb install -r ...`).
// It adds a fixed set of sample entries for the shots and removes them after,
// so use a test device: the library there is changed while it runs.
// Screens: Home, Library, Stats and Settings, in dark and light theme, and the
// Library with Android's largest common font size (130%).
// Home, Stats and the "checked ... ago" line follow the date, so a baseline
// made on another day can differ there: look, then --update.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const PKG = 'app.ayame.tracker';
const PORT = 9333;
const OUT = new URL('../screenshots/', import.meta.url);
const update = process.argv.includes('--update');
// A shot differs when more than this share of pixels changed noticeably.
const MAX_CHANGED = 0.002;

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk');
const adbPath = existsSync(join(sdk, 'platform-tools', 'adb.exe')) ? join(sdk, 'platform-tools', 'adb.exe') : 'adb';
const adb = (...args) => execFileSync(adbPath, args, { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the app's WebView over the DevTools protocol ----

async function connect() {
  const sockets = adb('shell', 'cat', '/proc/net/unix').toString().match(/webview_devtools_remote_\d+/g) || [];
  if (!sockets.length) throw new Error('Ayame is not running, or this is not a debug build.');
  adb('forward', `tcp:${PORT}`, `localabstract:${sockets.at(-1)}`);
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = pages.find((p) => p.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let next = 1;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
    waiting.delete(d.id);
  };
  return {
    async eval(expression) {
      const id = next++;
      const answer = new Promise((r) => waiting.set(id, r));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
      const d = await answer;
      if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'Script failed');
      return d.result?.result?.value;
    },
    close: () => ws.close(),
  };
}

async function launch() {
  adb('shell', 'am', 'force-stop', PKG);
  adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    try {
      const page = await connect();
      if (await page.eval(ready)) return page;
      page.close();
    } catch {
      // not up yet
    }
  }
  throw new Error('Ayame did not start.');
}

const ready = 'document.readyState === "complete" && !!document.querySelector("nav")';

/** Reload the page (keeps the app running, so what's in localStorage stays). */
async function reload(page) {
  await page.eval('setTimeout(() => location.reload(), 50), true');
  await sleep(1000);
  for (let i = 0; i < 30; i++) {
    if (await page.eval(ready).catch(() => false)) return;
    await sleep(1000);
  }
  throw new Error('Ayame did not come back after a reload.');
}

const setTheme = async (page, theme) => {
  await page.eval(`localStorage.setItem('theme', ${JSON.stringify(theme)}); true`);
  await reload(page);
};

// ---- sample library ----

const SAMPLE = [
  { title: 'Sekai Saikyou no Majo, Hajimemashita: Watashi dake Kouryaku Site', type: 'manga', current: 68, ongoing: true, tags: ['Adventure', 'Comedy', 'Fantasy', 'Magic'] },
  { title: "The World's Strongest Witch", current: 9, ongoing: true, released: 9 },
  { title: 'Even the Student Council Has Its Holes!', alias: 'Seitokai ni mo Ana wa Aru!', current: 7, total: 12, tags: ['Comedy', 'School'] },
  { title: 'Frieren', current: 3, total: 28, rating: 5, tags: ['Fantasy', 'Drama', 'Slice of Life', 'Adventure'] },
  { title: 'A book with a long name that goes on', type: 'book', status: 'planned', current: 0, total: 4 },
  { title: 'Completed film', type: 'movie', status: 'completed', current: 1, total: 1, rating: 4 },
];

const seed = (on) => `(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('ayame'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const at = '2026-01-01T12:00:00.000Z';
  await new Promise((res, rej) => {
    const tx = db.transaction('items', 'readwrite');
    const store = tx.objectStore('items');
    ${JSON.stringify(SAMPLE)}.forEach((o, i) => {
      const id = 'screens-' + i;
      ${on ? "store.put({ id, status: 'watching', type: 'anime', tags: [], createdAt: at, updatedAt: at, changedAt: at, ...o })" : 'store.delete(id)'};
    });
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
  db.close();
  return true;
})()`;

// ---- PNG (8-bit RGBA, no filtering: only what this script itself writes) ----

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng({ width, height, rgba }) {
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
function decodePng(buf) {
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const parts = [];
  for (let at = 8; at < buf.length;) {
    const len = buf.readUInt32BE(at);
    if (buf.toString('ascii', at + 4, at + 8) === 'IDAT') parts.push(buf.subarray(at + 8, at + 8 + len));
    at += 12 + len;
  }
  const rows = inflateSync(Buffer.concat(parts));
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) rows.copy(rgba, y * width * 4, y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1));
  return { width, height, rgba };
}

function capture() {
  const raw = adb('exec-out', 'screencap');
  const width = raw.readUInt32LE(0);
  const height = raw.readUInt32LE(4);
  // Newer Android adds a colour-space field to the 12-byte header.
  const header = raw.length - width * height * 4;
  return { width, height, rgba: Buffer.from(raw.subarray(header)) };
}

/** Share of pixels that differ, ignoring the status bar (clock, battery). */
function difference(a, b, skipRows) {
  if (a.width !== b.width || a.height !== b.height) return 1;
  let changed = 0;
  const start = skipRows * a.width * 4;
  for (let i = start; i < a.rgba.length; i += 4) {
    const d = Math.abs(a.rgba[i] - b.rgba[i]) + Math.abs(a.rgba[i + 1] - b.rgba[i + 1]) + Math.abs(a.rgba[i + 2] - b.rgba[i + 2]);
    if (d > 48) changed++;
  }
  return changed / ((a.rgba.length - start) / 4);
}

// ---- the run ----

const SCREENS = [
  ['home', 'Home'],
  ['library', 'Library'],
  ['stats', 'Stats'],
  ['settings', 'Settings'],
];

const tabButton = (tab) => `[...document.querySelectorAll('nav button, nav a')].find((x) => x.textContent.trim() === ${JSON.stringify(tab)})`;

async function show(page, tab) {
  if (tab === 'Home') {
    // Home opens on a random pick: make it the same pick every time.
    await page.eval(`(() => {
      let s = 42;
      Math.random = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
      ${tabButton('Library')}?.click();
      return true;
    })()`);
    await sleep(500);
  }
  const found = await page.eval(`(() => {
    const b = ${tabButton(tab)};
    b?.click();
    window.scrollTo(0, 0);
    return !!b;
  })()`);
  if (!found) throw new Error(`No ${tab} tab.`);
  await sleep(1500); // view transitions and covers
  await page.eval('document.getAnimations().forEach((a) => { try { a.finish(); } catch {} }); true');
  await sleep(200);
}

async function main() {
  mkdirSync(new URL('baseline/', OUT), { recursive: true });
  mkdirSync(new URL('current/', OUT), { recursive: true });
  const fontScale = adb('shell', 'settings', 'get', 'system', 'font_scale').toString().trim() || '1.0';
  const statusBar = Number((adb('shell', 'dumpsys', 'window').toString().match(/statusBars.*?frame=\[\d+,\d+\]\[\d+,(\d+)\]/) || [])[1]) || 150;

  let page = await launch();
  const savedTheme = await page.eval("localStorage.getItem('theme')");
  await page.eval(seed(true));
  const results = [];
  const shoot = async (name) => {
    const shot = capture();
    writeFileSync(new URL(`current/${name}.png`, OUT), encodePng(shot));
    const baselineFile = new URL(`baseline/${name}.png`, OUT);
    if (update || !existsSync(baselineFile)) {
      writeFileSync(baselineFile, encodePng(shot));
      results.push([name, update ? 'saved' : 'new baseline']);
      return;
    }
    const diff = difference(shot, decodePng(readFileSync(baselineFile)), statusBar);
    results.push([name, diff > MAX_CHANGED ? `CHANGED (${(diff * 100).toFixed(2)}% of pixels)` : 'same']);
  };

  try {
    for (const theme of ['dark', 'light']) {
      await setTheme(page, theme);
      for (const [key, tab] of SCREENS) {
        await show(page, tab);
        await shoot(`${key}-${theme}`);
      }
    }
    adb('shell', 'settings', 'put', 'system', 'font_scale', '1.3');
    page.close();
    page = await launch(); // text size is read when the app starts
    await setTheme(page, 'dark');
    await show(page, 'Library');
    await shoot('library-large-text');
  } finally {
    adb('shell', 'settings', 'put', 'system', 'font_scale', fontScale);
    try {
      await page.eval(seed(false));
      await page.eval(`(() => { const t = ${JSON.stringify(savedTheme)}; t ? localStorage.setItem('theme', t) : localStorage.removeItem('theme'); return true; })()`);
      await sleep(1500); // let the WebView write localStorage out before the app is stopped
      page.close();
    } catch {
      // the app may have closed
    }
    adb('shell', 'am', 'force-stop', PKG);
  }

  for (const [name, result] of results) console.log(`${name.padEnd(22)} ${result}`);
  console.log(`\nShots are in ${fileURLToPath(new URL('current/', OUT))}`);
  if (results.some(([, r]) => r.startsWith('CHANGED'))) {
    console.log('Look at the changed shots. If they are right, run with --update.');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
