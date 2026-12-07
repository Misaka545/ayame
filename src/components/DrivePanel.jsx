import { useCallback, useEffect, useState } from 'react';
import { ensureArchiveKey } from '../lib/archiveKey';
import {
  backUpCovers, connectArchive, disconnectArchive, getArchiveStatus, setArchiveMobileData,
} from '../lib/coverArchive';
import { subscribe } from '../lib/db';

function formatBytes(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '')} GB`;
}

function Row({ title, desc, children }) {
  return (
    <div className="setting-item">
      <div className="setting-info">
        <span className="setting-title">{title}</span>
        {desc && <span className="setting-desc">{desc}</span>}
      </div>
      {children && <div className="setting-control">{children}</div>}
    </div>
  );
}

// Settings → Google Drive: a copy of the custom covers in the user's own Drive.
export default function DrivePanel({ confirm, alert }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (withDrive = false) => {
    try {
      const next = await getArchiveStatus({ withDrive });
      setStatus((prev) => ({ ...next, usage: next.usage ?? prev?.usage ?? null, limit: next.limit ?? prev?.limit ?? null }));
    } catch (err) {
      console.error('Drive status failed:', err);
    }
  }, []);

  useEffect(() => {
    refresh(true);
    return subscribe((scope) => scope === 'archive' && refresh(false));
  }, [refresh]);

  if (!status) return null;
  const { hub } = status;

  if (!status.available) {
    return <Row title="Google Drive" desc="Available in the Windows and Android apps." />;
  }

  const connect = async () => {
    setBusy(true);
    try {
      await connectArchive({ ensureKey: hub ? ensureArchiveKey : undefined });
      await refresh(true);
    } catch (err) {
      const message = err?.message || String(err);
      if (!/cancel/i.test(message)) alert(message, 'Couldn’t connect Google Drive', { tone: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = () =>
    confirm(
      'Covers already in your Drive stay there. This device stops using them.',
      async () => {
        await disconnectArchive();
        await refresh(false);
      },
      'Disconnect Google Drive?',
      'Disconnect',
      { tone: 'warning' }
    );

  if (!status.connected) {
    if (!hub && !status.hasKey) {
      return <Row title="Google Drive" desc="Connect it on your computer first, then sync this phone." />;
    }
    return (
      <Row
        title={hub ? 'Back up covers to Google Drive' : 'Load covers from Google Drive'}
        desc={hub
          ? 'Phones can then load any cover, even away from home. Files are encrypted.'
          : 'For covers this phone doesn’t hold, when your computer can’t be reached.'}
      >
        <button className="settings-btn settings-btn-primary" onClick={connect} disabled={busy}>
          {busy ? 'Connecting…' : 'Connect'}
        </button>
      </Row>
    );
  }

  const space = status.usage != null
    ? ` · ${formatBytes(status.usage)}${status.limit ? ` of ${formatBytes(status.limit)}` : ''} used`
    : '';
  const { running } = status;
  let progress;
  if (running) progress = running.total ? `Uploading ${running.done} of ${running.total}…` : 'Checking…';
  else if (status.error) progress = status.error;
  else if (status.backedUp != null) progress = `${status.backedUp} of ${status.total} ${hub ? 'covers backed up' : 'covers on this phone are in Drive'}`;
  else progress = 'Not backed up yet';

  return (
    <>
      <Row title="Google Drive" desc={`${status.email || 'Connected'}${space}`}>
        <button className="settings-btn" onClick={disconnect}>Disconnect</button>
      </Row>
      <Row title="Covers in Drive" desc={progress}>
        <button className="settings-btn" onClick={() => backUpCovers()} disabled={!!running}>
          {running ? 'Backing up…' : 'Back up now'}
        </button>
      </Row>
      {!hub && (
        <div className="setting-item">
          <div className="setting-info">
            <span className="setting-title">Use mobile data</span>
            <span className="setting-desc">Load covers from Drive when not on Wi-Fi</span>
          </div>
          <label className="theme-switch" htmlFor="drive-mobile-data">
            <input
              type="checkbox"
              id="drive-mobile-data"
              checked={!!status.mobileData}
              onChange={(e) => setArchiveMobileData(e.target.checked)}
            />
            <div className="slider round" />
          </label>
        </div>
      )}
    </>
  );
}
