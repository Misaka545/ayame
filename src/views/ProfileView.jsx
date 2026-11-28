import { useRef } from 'react';
import WindowFrame from '../components/WindowFrame';
import { DownloadIcon, LogOutIcon, UploadIcon } from '../components/icons';
import { getAvatarUrl } from '../lib/utils';
import { sanitizeImportedItem } from '../lib/items';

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

// Profile tab: account info, theme, backup export/import, sign-out.
export default function ProfileView({ user, items, theme, onToggleTheme, importItems, onLogout, confirm, alert }) {
  const fileInputRef = useRef(null);

  const handleExport = () => {
    confirm('Do you want to export your entire collection to a backup file?', () => {
      downloadJson(items, `ayame-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`);
    }, 'Export Backup');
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
      confirm(`Importing ${validItems.length} items to the cloud database. This will merge with existing online data.${skippedNote} Proceed?`, async () => {
        try {
          await importItems(validItems);
          alert(`Imported ${validItems.length} items.`, 'Success');
        } catch (err) {
          console.error('Import failed:', err);
          alert('Import failed partway through. Some items may not have been saved.', 'Import Error');
        }
      }, 'Import Storage');
    };
    reader.readAsText(file);
  };

  return (
    <div className="fade-in content-container user-profile-tab" style={{ paddingTop: '2rem' }}>
      <WindowFrame title="Account Profile">
        <div className="user-profile-content">
          <div className="user-avatar-section">
            <img src={getAvatarUrl(user)} alt="Avatar" className="user-avatar-large" referrerPolicy="no-referrer" />
            <h2 className="heading-serif user-name">{user.displayName || 'User'}</h2>
            <p className="user-email">{user.email}</p>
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

            <h3 className="settings-heading">Data Management</h3>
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

            <div className="settings-divider" />

            <button
              className="setting-action-btn danger-btn"
              onClick={() => confirm('Are you sure you want to sign out?', onLogout, 'Sign Out')}
            >
              <LogOutIcon size={20} />
              Sign Out
            </button>
          </div>
        </div>
      </WindowFrame>
    </div>
  );
}
