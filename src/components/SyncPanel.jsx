import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  clearPairedHost, decodePairing, encodePairing, forgetPeer, getDeviceInfo, getPairedHost,
  getPeers, setDeviceName, syncWithPairedHost,
} from '../lib/sync';
import { desktopHost, httpTransport, isDesktopApp, isNativeApp, openAppSettings, requestCamera, setHostPreferred } from '../lib/platform';
import { formatRelativeTime } from '../lib/history';
import QrScanner from './QrScanner';
import './SyncPanel.css';

function DeviceName({ device, onChange }) {
  const [draft, setDraft] = useState(null);
  if (!device) return null;
  const save = async () => {
    if (draft !== null && draft.trim() && draft.trim() !== device.name) onChange(await setDeviceName(draft));
    setDraft(null);
  };
  return (
    <div className="setting-item">
      <div className="setting-info">
        <span className="setting-title">This device</span>
        <span className="setting-desc">Shown on your other devices</span>
      </div>
      <input
        className="sync-name-input"
        value={draft ?? device.name}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        maxLength={40}
        aria-label="Device name"
      />
    </div>
  );
}

// ---- computer: host ----

function HostPanel({ confirm }) {
  const [status, setStatus] = useState(null);
  const [address, setAddress] = useState(null);
  const [qr, setQr] = useState(null);
  const [peers, setPeers] = useState({});
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    const [s, p] = await Promise.all([desktopHost.status(), getPeers()]);
    setStatus(s);
    setPeers(p);
  }, []);

  useEffect(() => {
    refresh();
    // Paired devices' "last synced" changes while this screen is open
    const t = setInterval(refresh, 5000);
    return () => clearInterval(t);
  }, [refresh]);

  const host = address && status?.addresses?.includes(address) ? address : status?.addresses?.[0];
  const code = status?.running && host ? encodePairing({ host, port: status.port, token: status.token }) : null;

  useEffect(() => {
    if (!code) return;
    let alive = true;
    QRCode.toDataURL(code, { margin: 1, width: 440, errorCorrectionLevel: 'M' })
      .then((url) => alive && setQr({ code, url }))
      .catch(console.error);
    return () => { alive = false; };
  }, [code]);

  const toggle = async () => {
    setBusy(true);
    try {
      if (status?.running) {
        setStatus(await desktopHost.stop());
        setHostPreferred(false);
      } else {
        setStatus(await desktopHost.start());
        setHostPreferred(true);
      }
    } catch (err) {
      setStatus((s) => ({ ...s, lastError: String(err?.message || err) }));
    } finally {
      setBusy(false);
    }
  };

  const reset = () =>
    confirm('Phones paired with the current code will need to scan again.', async () => {
      setStatus(await desktopHost.resetPairing());
    }, 'Make a new pairing code?', 'New code', { tone: 'warning' });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked; the code is visible to copy by hand
    }
  };

  const clients = Object.values(peers).filter((p) => p.role === 'client');

  return (
    <>
      <div className="setting-item">
        <div className="setting-info">
          <span className="setting-title">Phone sync</span>
          <span className="setting-desc">
            {status?.running ? `On · port ${status.port}` : 'Off — phones on your Wi-Fi can sync with this computer when on'}
          </span>
        </div>
        <label className="theme-switch" htmlFor="sync-host-switch">
          <input type="checkbox" id="sync-host-switch" checked={!!status?.running} onChange={toggle} disabled={busy || !status} />
          <div className="slider round" />
        </label>
      </div>

      {status?.lastError && <p className="sync-error">{status.lastError}</p>}

      {status?.running && (
        host ? (
          <div className="sync-pairing">
            {qr?.code === code && <img className="sync-qr" src={qr.url} alt="Pairing QR code" />}
            <div className="sync-pairing-info">
              <p className="setting-desc">
                In Ayame on your phone, open <strong>Settings → Devices &amp; Sync</strong> and scan this code, or paste the text below. Both devices must be on the same Wi-Fi.
              </p>
              <div className="sync-code">
                <code>{code}</code>
                <button className="sync-small-btn" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
              </div>
              {status.addresses.length > 1 && (
                <label className="sync-address">
                  <span>Network address</span>
                  <select value={host} onChange={(e) => setAddress(e.target.value)}>
                    {status.addresses.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
              )}
              <p className="sync-note">
                Windows may ask whether to allow Ayame on private networks — allow it, or phones can't connect.
              </p>
              <button className="sync-link-btn" onClick={reset}>Make a new pairing code</button>
            </div>
          </div>
        ) : (
          <p className="sync-error">This computer isn't connected to a network, so phones can't reach it.</p>
        )
      )}

      {clients.length > 0 && (
        <div className="sync-peers">
          <span className="elegant-label">Paired devices</span>
          <ul>
            {clients.map((p) => (
              <li key={p.id}>
                <span className="sync-peer-name">{p.name || 'Device'}</span>
                <span className="sync-peer-time">{p.lastSyncAt ? `synced ${formatRelativeTime(p.lastSyncAt)}` : 'never synced'}</span>
                <button
                  className="sync-small-btn"
                  onClick={async () => {
                    await forgetPeer(p.id);
                    refresh();
                  }}
                  title="Remove from this list (make a new pairing code to block it)"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

// ---- phone / browser: client ----

function ClientPanel({ syncState, onSyncNow, onPaired }) {
  const [paired, setPaired] = useState(undefined);
  const [codeText, setCodeText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cameraBlocked, setCameraBlocked] = useState(false);

  useEffect(() => {
    // undefined means "still loading", so map "not paired" to null
    getPairedHost().then((p) => setPaired(p ?? null));
  }, [syncState.lastSyncAt]);

  const native = isNativeApp();

  const pairWith = async (text) => {
    const pairing = decodePairing(text);
    if (!pairing) {
      setError('That code doesn’t look right. Copy the whole code shown on your computer (it starts with “ayame-sync:”).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await syncWithPairedHost(httpTransport, pairing);
      setCodeText('');
      setPaired(await getPairedHost());
      onPaired();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const connect = (e) => {
    e.preventDefault();
    pairWith(codeText);
  };

  const scan = async () => {
    setError(null);
    setCameraBlocked(false);
    try {
      if (await requestCamera()) setScanning(true);
      else setCameraBlocked(true);
    } catch (err) {
      setError(err.message || String(err));
    }
  };

  const scanned = (text) => {
    setScanning(false);
    setCodeText(text);
    pairWith(text);
  };

  const scanFailed = (err) => {
    setScanning(false);
    setError(err?.message || 'The camera could not be started.');
  };

  if (paired === undefined) return null;

  if (!paired) {
    return (
      <form className="sync-connect" onSubmit={connect}>
        <p className="setting-desc">
          On your computer, open Ayame → <strong>Settings → Devices &amp; Sync</strong> and turn on phone sync.
          {native ? ' Then scan the QR code shown there, or paste its text below.' : ' Then paste the code shown there.'}
        </p>
        {native && (
          <button type="button" className="settings-btn settings-btn-primary sync-scan-btn" onClick={scan} disabled={busy}>
            Scan QR code
          </button>
        )}
        <input
          className="elegant-input"
          placeholder="ayame-sync:192.168.…"
          value={codeText}
          onChange={(e) => setCodeText(e.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label="Pairing code"
        />
        {cameraBlocked && (
          <p className="sync-error">
            Ayame needs the camera to scan the code.{' '}
            <button type="button" className="inline-link" onClick={() => openAppSettings()}>Allow it in Settings</button>
            {' '}or paste the code instead.
          </p>
        )}
        {error && <p className="sync-error">{error}</p>}
        {scanning && <QrScanner onResult={scanned} onCancel={() => setScanning(false)} onError={scanFailed} />}
        <button type="submit" className="settings-btn settings-btn-primary sync-connect-btn" disabled={busy || !codeText.trim()}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </form>
    );
  }

  return (
    <>
      <div className="setting-item">
        <div className="setting-info">
          <span className="setting-title">{paired.name || 'Computer'}</span>
          <span className="setting-desc">
            {syncState.running
              ? 'Syncing…'
              : syncState.lastSyncAt
                ? `Synced ${formatRelativeTime(syncState.lastSyncAt)}${syncState.lastResult ? ` · ↑${syncState.lastResult.sent} ↓${syncState.lastResult.received}` : ''}`
                : `${paired.host}:${paired.port}`}
          </span>
        </div>
        <button className="settings-btn" onClick={onSyncNow} disabled={syncState.running}>
          Sync now
        </button>
      </div>
      {syncState.error && <p className="sync-error">{syncState.error}</p>}
      <div>
        <button
          className="sync-link-btn"
          onClick={async () => {
            await clearPairedHost();
            setPaired(null);
          }}
        >
          Disconnect from this computer
        </button>
      </div>
    </>
  );
}

/** Settings → Devices & Sync */
export default function SyncPanel({ confirm, syncState, onSyncNow, onPaired }) {
  const [device, setDevice] = useState(null);
  useEffect(() => {
    getDeviceInfo().then(setDevice);
  }, []);

  return (
    <>
      <DeviceName device={device} onChange={setDevice} />
      {isDesktopApp() ? (
        <HostPanel confirm={confirm} />
      ) : (
        <ClientPanel syncState={syncState} onSyncNow={onSyncNow} onPaired={onPaired} />
      )}
    </>
  );
}
