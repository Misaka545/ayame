import { useEffect, useRef, useState } from 'react';
import WindowFrame from '../components/WindowFrame';
import ImportDialog from '../components/ImportDialog';
import SyncPanel from '../components/SyncPanel';
import { DownloadIcon, UploadIcon } from '../components/icons';
import { sanitizeImportedItem } from '../lib/items';
import { getStorageInfo, requestPersistentStorage } from '../lib/db';

function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

// Profile tab: local library info, theme, backup export/import.
export default function ProfileView({ items, history, theme, onToggleTheme, importItems, confirm, alert, syncState, onSyncNow }) {
  const fileInputRef = useRef(null);
  const [storage, setStorage] = useState(null);
  const [importSource, setImportSource] = useState(null); // 'mal' | 'anilist' | null

  useEffect(() => {
    let alive = true;
    getStorageInfo().then((info) => alive && setStorage(info));
    return () => { alive = false; };
  }, [items.length, history.length]);

  const handleExport = () => {
    confirm('Do you want to export your entire collection to a backup file?', () => {
      downloadJson(items, `ayame-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`);
    }, 'Export Backup');
  };

  const handlePersist = async () => {
    const granted = await requestPersistentStorage();
    setStorage(await getStorageInfo());
    if (!granted) {
      alert('Your browser declined persistent storage. Installing Ayame as an app (browser menu → Install) usually allows it. Keep exporting backups regularly.', 'Storage');
    }
  };

  const handleImport = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (event) => {
      let importedData;
      try {
        importedData = JSON.parse(event.target.result);
      } catch {
        alert('Failed to parse JSON file.', 'Import Error');
        return;
      }
      if (!Array.isArray(importedData)) {
        alert('Invalid JSON structure. Needs to be an array of tracker items.', 'Import Error');
        return;
      }
      const validItems = importedData.map(sanitizeImportedItem).filter(Boolean);
      const skipped = importedData.length - validItems.length;
      if (validItems.length === 0) {
        alert('No valid entries found in this file (each entry needs a title).', 'Import Error');
        return;
      }
      const skippedNote = skipped > 0 ? ` ${skipped} invalid entr${skipped === 1 ? 'y' : 'ies'} will be skipped.` : '';
      confirm(`Import ${validItems.length} items into this device's library? Entries with the same ID will be replaced.${skippedNote}`, async () => {
        try {
          await importItems(validItems);
          alert(`Imported ${validItems.length} items.`, 'Success');
        } catch (err) {
          console.error('Import failed:', err);
          alert('Import failed. No changes were saved.', 'Import Error');
        }
      }, 'Import Backup');
    };
    reader.readAsText(file);
  };

  return (
    <div className="fade-in content-container user-profile-tab" style={{ paddingTop: '2rem' }}>
      <WindowFrame title="Your Library">
        <div className="user-profile-content">
          <div className="user-avatar-section">
            <img src="/icon.png" alt="" className="user-avatar-large" style={{ objectFit: 'contain', padding: '0.75rem' }} />
            <h2 className="heading-serif user-name">Ayame</h2>
            <p className="user-email">
              {items.length} entr{items.length === 1 ? 'y' : 'ies'} · stored on this device
            </p>
          </div>

          <div className="user-settings-section">
            <h3 className="settings-heading">Preferences</h3>
            <div className="setting-item">
              <div className="setting-info">
                <span className="setting-title">Theme</span>
                <span className="setting-desc">{theme === 'dark' ? 'Dark Mode' : 'Light Mode'}</span>
              </div>
              <label className="theme-switch" htmlFor="profile-theme-switch">
                <input type="checkbox" id="profile-theme-switch" checked={theme === 'dark'} onChange={onToggleTheme} />
                <div className="slider round" />
              </label>
            </div>

            <h3 className="settings-heading">Storage</h3>
            <div className="setting-item">
              <div className="setting-info">
                <span className="setting-title">Space used</span>
                <span className="setting-desc">{formatBytes(storage?.usage)}</span>
              </div>
            </div>
            <div className="setting-item">
              <div className="setting-info">
                <span className="setting-title">Protected from cleanup</span>
                <span className="setting-desc">
                  {storage?.persisted
                    ? 'Yes — the browser will not clear this data automatically'
                    : 'No — the browser may clear it when the disk is low'}
                </span>
              </div>
              {storage && !storage.persisted && (
                <button className="setting-action-btn" style={{ width: 'auto' }} onClick={handlePersist}>Protect</button>
              )}
            </div>

            <SyncPanel confirm={confirm} syncState={syncState} onSyncNow={onSyncNow} onPaired={onSyncNow} />

            <h3 className="settings-heading">Backup</h3>
            <p className="setting-desc" style={{ marginBottom: '0.75rem' }}>
              Your library is only saved on this device. Export a backup file regularly, and use it to move your library to another device.
            </p>
            <input
              type="file"
              accept=".json,application/json"
              ref={fileInputRef}
              onChange={handleImport}
              style={{ display: 'none' }}
            />
            <div className="settings-action-row">
              <button className="setting-action-btn" onClick={handleExport}>
                <UploadIcon size={20} />
                Export Data
              </button>
              <button className="setting-action-btn" onClick={() => fileInputRef.current?.click()}>
                <DownloadIcon size={20} />
                Import Data
              </button>
            </div>

            <h3 className="settings-heading">Import from other sites</h3>
            <p className="setting-desc" style={{ marginBottom: '0.75rem' }}>
              Bring in your list from MyAnimeList or AniList. You'll see a preview before anything is saved.
            </p>
            <div className="settings-action-row">
              <button className="setting-action-btn" onClick={() => setImportSource('mal')}>
                <DownloadIcon size={20} />
                MyAnimeList
              </button>
              <button className="setting-action-btn" onClick={() => setImportSource('anilist')}>
                <DownloadIcon size={20} />
                AniList
              </button>
            </div>
          </div>
        </div>
      </WindowFrame>

      {importSource && (
        <ImportDialog
          source={importSource}
          existingItems={items}
          importItems={importItems}
          onClose={() => setImportSource(null)}
          onDone={({ added, updated, skipped }) => {
            setImportSource(null);
            const parts = [`${added} added`];
            if (updated) parts.push(`${updated} updated`);
            if (skipped) parts.push(`${skipped} left unchanged`);
            alert(`Import finished: ${parts.join(', ')}.`, 'Import Complete');
          }}
        />
      )}
    </div>
  );
}
