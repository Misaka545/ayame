import { useCallback, useEffect, useState } from 'react';
import { ensureArchiveKey, getArchiveKey, receiveArchiveKey } from '../lib/archiveKey';
import {
  backUpCovers, connectArchive, disconnectArchive, forgetArchiveMisses, getArchiveStatus, setArchiveMobileData,
} from '../lib/coverArchive';
import { setMeta, subscribe } from '../lib/db';
import {
  backUpLibrary, getLibraryBackupSettings, listLibraryBackups, readLibraryBackup, setLibraryBackup,
} from '../lib/libraryBackup';
import { formatRelativeTime } from '../lib/history';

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

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The recovery key is the archive key: it opens covers and library backups.
// Pasted keys may carry spaces or line breaks.
const cleanKey = (v) => (v || '').replace(/\s+/g, '');

// Settings → Google Drive: encrypted copies of the custom covers and of the
// library in the user's own Drive.
export default function DrivePanel({ confirm, alert, importItems }) {
  const [status, setStatus] = useState(null);
  const [library, setLibrary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [askKey, setAskKey] = useState(null); // backup waiting for a recovery key
  const [keyInput, setKeyInput] = useState('');

  const refresh = useCallback(async (withDrive = false) => {
    try {
      const next = await getArchiveStatus({ withDrive });
      setStatus((prev) => ({ ...next, usage: next.usage ?? prev?.usage ?? null, limit: next.limit ?? prev?.limit ?? null }));
      setLibrary(await getLibraryBackupSettings());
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

  // A recovery key typed in on a device that lost its own (or never had one).
  const applyRecoveryKey = async (typed) => {
    const key = cleanKey(typed);
    if (!(await receiveArchiveKey(key)) && key !== (await getArchiveKey())) {
      alert('It is 44 characters long and ends with “=”.', 'That isn’t a recovery key', { tone: 'error' });
      return false;
    }
    forgetArchiveMisses();
    await refresh(false);
    return true;
  };

  const keyForm = (onSubmit, label) => (
    <form
      className="drive-key-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(keyInput);
      }}
    >
      <input
        className="elegant-input"
        value={keyInput}
        onChange={(e) => setKeyInput(e.target.value)}
        placeholder="Recovery key"
        aria-label="Recovery key"
        autoComplete="off"
        spellCheck={false}
      />
      <button className="settings-btn settings-btn-primary" type="submit" disabled={!cleanKey(keyInput)}>{label}</button>
    </form>
  );

  if (!status.connected) {
    if (!hub && !status.hasKey) {
      return (
        <>
          <Row title="Google Drive" desc="Connect it on your computer first, then sync this phone." />
          <Row title="Lost your computer?" desc="Enter the recovery key you saved to use your Drive backups here." />
          {keyForm(async (k) => (await applyRecoveryKey(k)) && setKeyInput(''), 'Use key')}
        </>
      );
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

  const copyRecoveryKey = async () => {
    const key = await getArchiveKey();
    try {
      await navigator.clipboard.writeText(key);
      alert('Keep it somewhere safe, like a password manager. With it, a new computer or phone can open your Drive backups.', 'Recovery key copied', { tone: 'success' });
    } catch {
      alert(key, 'Your recovery key');
    }
  };

  const restoreFrom = async (backup, recoveryKey) => {
    const parsed = await readLibraryBackup(backup.id, { recoveryKey });
    if (recoveryKey) {
      // The covers in Drive were sealed with this key too; use it from now on.
      await setMeta('archiveKey', cleanKey(recoveryKey));
      forgetArchiveMisses();
    }
    const what = `${plural(parsed.items.length, 'entry', 'entries')} and ${plural(parsed.history.length, 'progress record', 'progress records')}`;
    confirm(`Adds ${what} from ${backup.date}. Entries you already have are replaced by the backup’s version.`, async () => {
      try {
        await importItems(parsed.items, parsed.history);
        alert(`Added ${what}. Covers load from Drive as you scroll.`, 'Library restored', { tone: 'success' });
      } catch (err) {
        console.error('Restore failed:', err);
        alert('No changes were saved.', 'Restore failed', { tone: 'error' });
      }
    }, 'Restore library?', 'Restore');
  };

  const restore = async (recoveryKey) => {
    setRestoring(true);
    try {
      const backup = askKey || (await listLibraryBackups())[0];
      if (!backup) {
        alert('Turn on library backup on your computer first.', 'No library backups in Drive');
        return;
      }
      try {
        await restoreFrom(backup, recoveryKey);
        setAskKey(null);
        setKeyInput('');
      } catch (err) {
        if (!recoveryKey && /recovery key|doesn’t open/i.test(err.message)) setAskKey(backup);
        else alert(err.message, 'Couldn’t restore', { tone: 'error' });
      }
    } catch (err) {
      alert(err.message, 'Couldn’t restore', { tone: 'error' });
    } finally {
      setRestoring(false);
    }
  };

  let libraryDesc = 'A daily encrypted copy of your entries and history; the last 14 days are kept';
  if (library?.error) libraryDesc = library.error;
  else if (library?.on && library.lastAt) libraryDesc = `Backed up ${formatRelativeTime(library.lastAt)} · last 14 days kept`;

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
      {hub && library && (
        <div className="setting-item">
          <div className="setting-info">
            <span className="setting-title">Back up library</span>
            <span className="setting-desc">{libraryDesc}</span>
          </div>
          <label className="theme-switch" htmlFor="drive-library">
            <input
              type="checkbox"
              id="drive-library"
              checked={!!library.on}
              onChange={async (e) => {
                await setLibraryBackup(e.target.checked);
                if (e.target.checked) backUpLibrary();
              }}
            />
            <div className="slider round" />
          </label>
        </div>
      )}
      {hub && (
        <Row title="Recovery key" desc="Opens your Drive backups on a new device if this computer is lost">
          <button className="settings-btn" onClick={copyRecoveryKey}>Copy</button>
        </Row>
      )}
      <Row
        title="Restore library from Drive"
        desc={askKey
          ? `The backup from ${askKey.date} was made with another key. Enter the recovery key you saved.`
          : 'Adds the newest backup’s entries to this device'}
      >
        {!askKey && (
          <button className="settings-btn" onClick={() => restore()} disabled={restoring}>
            {restoring ? 'Reading…' : 'Restore…'}
          </button>
        )}
      </Row>
      {askKey && keyForm((k) => restore(k), restoring ? 'Opening…' : 'Open')}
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
