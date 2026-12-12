// Platform glue: the Wails desktop app (window.go / window.runtime) and the
// HTTP transport used by phones/browsers to reach a desktop host.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { handleSyncRequest, SYNC_PROTOCOL } from './sync';
import { sha256Hex } from './sha256';
import { AAD_REQUEST, AAD_RESPONSE, open, seal } from './syncCrypto';

const wailsApp = () => (typeof window !== 'undefined' ? window.go?.main?.App : undefined);

export const isDesktopApp = () => !!wailsApp();

/** The Android (Capacitor) app. */
export const isNativeApp = () => Capacitor.isNativePlatform();

// In-app QR scanner: the camera runs behind the WebView (see QrScanner.jsx).
const scannerPlugin = () => import('@capacitor-mlkit/barcode-scanning');

/** Ask for the camera; true when it may be used. */
export async function requestCamera() {
  const { BarcodeScanner } = await scannerPlugin();
  const { camera } = await BarcodeScanner.checkPermissions();
  const ok = (state) => state === 'granted' || state === 'limited';
  if (ok(camera)) return true;
  return ok((await BarcodeScanner.requestPermissions()).camera);
}

export async function openAppSettings() {
  const { BarcodeScanner } = await scannerPlugin();
  await BarcodeScanner.openSettings();
}

/** Start the camera; onCodes gets the raw text of every QR code seen. Returns a stop function. */
export async function startQrScan(onCodes) {
  const { BarcodeScanner, BarcodeFormat } = await scannerPlugin();
  const listener = await BarcodeScanner.addListener('barcodesScanned', ({ barcodes }) => {
    onCodes(barcodes.map((b) => b.rawValue).filter(Boolean));
  });
  await BarcodeScanner.startScan({ formats: [BarcodeFormat.QrCode] });
  const { available } = await BarcodeScanner.isTorchAvailable().catch(() => ({ available: false }));
  return {
    torch: available,
    toggleTorch: () => BarcodeScanner.toggleTorch(),
    stop: async () => {
      await listener.remove();
      await BarcodeScanner.stopScan();
    },
  };
}

// Thin wrappers around the Go methods in desktop/app.go
export const desktopHost = {
  start: () => wailsApp().StartSyncHost(),
  stop: () => wailsApp().StopSyncHost(),
  status: () => wailsApp().GetSyncHostStatus(),
  resetPairing: () => wailsApp().ResetPairing(),
};

// Window controls for the frameless desktop window (Wails runtime)
const wailsRuntime = () => (typeof window !== 'undefined' ? window.runtime : undefined);

export const desktopWindow = {
  minimise: () => wailsRuntime()?.WindowMinimise(),
  toggleMaximise: () => wailsRuntime()?.WindowToggleMaximise(),
  isMaximised: () => wailsRuntime()?.WindowIsMaximised?.() ?? Promise.resolve(false),
  close: () => wailsRuntime()?.Quit(),
};

/**
 * Open a link in the user's browser (the desktop app has no tabs of its own).
 * Links can come from imported files or other devices, so only web links are
 * opened: a file: or custom-scheme URL could launch programs on the desktop.
 */
export function openExternal(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
  url = parsed.href;
  const runtime = wailsRuntime();
  if (isDesktopApp() && runtime?.BrowserOpenURL) runtime.BrowserOpenURL(url);
  // Android's WebView ignores window.open; Capacitor sends a page that leaves
  // the app to the phone's browser and leaves the app where it was.
  else if (isNativeApp()) window.location.href = url;
  else window.open(url, '_blank', 'noopener,noreferrer');
}

const HOST_PREF_KEY = 'ayame-sync-host-enabled';

export function isHostPreferred() {
  try {
    return localStorage.getItem(HOST_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setHostPreferred(on) {
  try {
    localStorage.setItem(HOST_PREF_KEY, on ? '1' : '0');
  } catch {
    // preference just won't persist
  }
}

let bridged = false;

/**
 * Desktop only: answer sync requests that the Go server relays from phones,
 * and re-open the sync port if it was on last time. `onSynced(response)` runs
 * after each successful exchange.
 */
export function initDesktopSync(onSynced) {
  if (bridged || !isDesktopApp() || !window.runtime?.EventsOn) return;
  bridged = true;
  window.runtime.EventsOn('sync:request', async (id, body) => {
    let response;
    let request = null;
    try {
      request = JSON.parse(body);
      response = await handleSyncRequest(request);
    } catch (err) {
      console.error('Sync request failed:', err);
      response = { error: err?.message || 'Sync failed on the computer.' };
    }
    wailsApp().RespondSync(id, JSON.stringify(response));
    if (!response.error) onSynced?.(response, request);
  });
  if (isHostPreferred()) desktopHost.start().catch((err) => console.error('Could not start sync host:', err));
}

// What the computer's sync server speaks (null when it can't be reached).
async function hostProtocol(host, port) {
  try {
    const res = await fetch(`http://${host}:${port}/ayame/ping`, { signal: AbortSignal.timeout(5000) });
    const json = await res.json();
    return json?.app === 'ayame' && Number.isInteger(json.protocol) ? json.protocol : null;
  } catch {
    return null;
  }
}

/**
 * HTTP transport for syncWithHost: POSTs to the desktop's LAN server. Each
 * message is encrypted with a key made from the pairing code, which itself
 * never leaves the device.
 */
export function httpTransport({ host, port, token }, { timeoutMs = 120_000 } = {}) {
  return async (request) => {
    const body = JSON.stringify(await seal(token, request, AAD_REQUEST));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(`http://${host}:${port}/ayame/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: controller.signal,
      });
    } catch {
      const err = new Error(
        `Can't reach your computer at ${host}. Check that both devices are on the same Wi-Fi and that Ayame is open there with phone sync turned on.`
      );
      err.unreachable = true; // worth looking for the computer at a new address
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      // An older computer app still expects the code in the clear and
      // answers 401; say what actually helps.
      if (res.status === 401) {
        const protocol = await hostProtocol(host, port);
        if (protocol != null && protocol < SYNC_PROTOCOL) {
          throw new Error('Update Ayame on your computer to keep syncing with this phone.');
        }
      }
      throw new Error(json?.error || `Sync failed (${res.status}).`);
    }
    try {
      return await open(token, json, AAD_RESPONSE);
    } catch {
      throw new Error("Your computer's answer could not be read. Scan the pairing code on your computer again.");
    }
  };
}

const LanDiscovery = registerPlugin('LanDiscovery');

/**
 * Look for the paired computer on this Wi-Fi (Android app only), for when its
 * address changed: { host, port } or null. The probe carries a hint derived
 * from the pairing token, so only that computer answers (desktop/discovery.go).
 */
export async function findPairedHost({ token, port }) {
  if (!isNativeApp()) return null;
  try {
    return await LanDiscovery.find({ hint: sha256Hex(`ayame-discover:${token}`).slice(0, 16), port, timeoutMs: 2500 });
  } catch {
    return null;
  }
}
