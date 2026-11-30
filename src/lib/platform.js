// Platform glue: the Wails desktop app (window.go / window.runtime) and the
// HTTP transport used by phones/browsers to reach a desktop host.
import { Capacitor } from '@capacitor/core';
import { handleSyncRequest } from './sync';

const wailsApp = () => (typeof window !== 'undefined' ? window.go?.main?.App : undefined);

export const isDesktopApp = () => !!wailsApp();

/** The Android (Capacitor) app. */
export const isNativeApp = () => Capacitor.isNativePlatform();

/**
 * Android: scan the pairing QR code shown on the computer with Google's
 * ready-made scanner (no camera permission needed). Resolves to the code's
 * text, or null if the user backs out.
 */
export async function scanPairingCode() {
  const { BarcodeScanner, BarcodeFormat } = await import('@capacitor-mlkit/barcode-scanning');
  const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
  if (!available) {
    await BarcodeScanner.installGoogleBarcodeScannerModule();
    throw new Error('Getting the QR scanner ready (a one-time download from Google Play services). Try again in a moment.');
  }
  try {
    const { barcodes } = await BarcodeScanner.scan({ formats: [BarcodeFormat.QrCode] });
    return barcodes[0]?.rawValue ?? null;
  } catch (err) {
    if (/cancel/i.test(String(err?.message || err))) return null;
    throw err;
  }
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

/** Open a link in the user's browser (the desktop app has no tabs of its own). */
export function openExternal(url) {
  const runtime = wailsRuntime();
  if (isDesktopApp() && runtime?.BrowserOpenURL) runtime.BrowserOpenURL(url);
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

/** HTTP transport for syncWithHost: POSTs to the desktop's LAN server. */
export function httpTransport({ host, port, token }) {
  return async (request) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120_000);
    let res;
    try {
      res = await fetch(`http://${host}:${port}/ayame/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(request),
        signal: controller.signal,
      });
    } catch {
      throw new Error(
        `Can't reach your computer at ${host}. Check that both devices are on the same Wi-Fi and that Ayame is open there with phone sync turned on.`
      );
    } finally {
      clearTimeout(timer);
    }
    const json = await res.json().catch(() => null);
    if (!res.ok) throw new Error(json?.error || `Sync failed (${res.status}).`);
    return json;
  };
}
