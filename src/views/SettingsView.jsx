import { useEffect, useRef, useState } from 'react';
import ImportDialog from '../components/ImportDialog';
import SyncPanel from '../components/SyncPanel';
import { DownloadIcon, MoonIcon, SunIcon, UploadIcon } from '../components/icons';
import { sanitizeImportedItem } from '../lib/items';
import { getStorageInfo, requestPersistentStorage } from '../lib/db';
import { isDesktopApp } from '../lib/platform';
import { getLenis } from '../lib/smoothScroll';
import './SettingsView.css';

const SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'sync', label: 'Devices & Sync' },
  { id: 'storage', label: 'Storage' },
  { id: 'backup', label: 'Backup' },
  { id: 'import', label: 'Import' },
  { id: 'about', label: 'About' },
];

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

function Section({ id, title, description, children }) {
  return (
    <section className="settings-section" id={`settings-${id}`} aria-labelledby={`settings-${id}-title`}>
      <header className="settings-section-header">
        <h3 className="settings-section-title" id={`settings-${id}-title`}>{title}</h3>
        {description && <p className="settings-section-desc">{description}</p>}
      </header>
      <div className="settings-card">{children}</div>
    </section>
  );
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

function ThemePicker({ theme, onChange }) {
  const options = [
    { value: 'light', label: 'Light', Icon: SunIcon },
    { value: 'dark', label: 'Dark', Icon: MoonIcon },
  ];
  return (
    <div className="settings-segmented" role="radiogroup" aria-label="Theme">
      {options.map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={theme === value}
          className={theme === value ? 'active' : ''}
          onClick={() => onChange(value)}
        >
          <Icon size={15} />
          {label}
        </button>
      ))}
    </div>
  );
}

// Settings tab: appearance, sync, storage, backup and imports.
export default function SettingsView({ items, history, theme, onSetTheme, importItems, confirm, alert, syncState, onSyncNow }) {
  const fileInputRef = useRef(null);
  const [storage, setStorage] = useState(null);
  const [importSource, setImportSource] = useState(null); // 'mal' | 'anilist' | null
  const desktop = isDesktopApp();

  useEffect(() => {
    let alive = true;
    getStorageInfo().then((info) => alive && setStorage(info));
    return () => { alive = false; };
  }, [items.length, history.length]);

  const jumpTo = (id) => (e) => {
    e.preventDefault();
    const target = document.getElementById(`settings-${id}`);
    if (!target) return;
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(target, { offset: -80 });
    else target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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

  const usagePct = storage?.usage != null && storage?.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : null;

  return (
    <div className="fade-in content-container settings-view">
      <header className="settings-header">
        <h2 className="settings-heading heading-serif">Settings</h2>
        <p className="settings-subtitle">
          {items.length} entr{items.length === 1 ? 'y' : 'ies'} · saved on this device
        </p>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a key={s.id} href={`#settings-${s.id}`} onClick={jumpTo(s.id)}>{s.label}</a>
          ))}
        </nav>

        <div className="settings-sections">
          <Section id="appearance" title="Appearance">
            <Row title="Theme" desc="How Ayame looks on this device">
              <ThemePicker theme={theme} onChange={onSetTheme} />
            </Row>
          </Section>

          <Section
            id="sync"
            title="Devices & Sync"
            description={desktop
              ? 'Let phones on your Wi-Fi sync their library with this computer.'
              : 'Keep this device in step with Ayame on your computer over Wi-Fi.'}
          >
            <SyncPanel confirm={confirm} syncState={syncState} onSyncNow={onSyncNow} onPaired={onSyncNow} />
          </Section>

          <Section id="storage" title="Storage">
            <div className="setting-item setting-item-stack">
              <div className="setting-info">
                <span className="setting-title">Space used</span>
                <span className="setting-desc">
                  {formatBytes(storage?.usage)}
                  {storage?.quota ? ` of ${formatBytes(storage.quota)} available` : ''}
                </span>
              </div>
              {usagePct != null && (
                <div
                  className="settings-meter"
                  role="meter"
                  aria-label="Storage used"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(usagePct)}
                >
                  <span style={{ width: `${Math.max(usagePct, 0.75)}%` }} />
                </div>
              )}
            </div>
            <Row
              title="Protected from cleanup"
              desc={storage?.persisted
                ? 'On — your library won’t be cleared automatically'
                : 'Off — the browser may clear data when the disk is low'}
            >
              {storage && !storage.persisted && (
                <button className="settings-btn" onClick={handlePersist}>Protect</button>
              )}
              {storage?.persisted && <span className="settings-badge">Protected</span>}
            </Row>
          </Section>

          <Section
            id="backup"
            title="Backup"
            description="Your library lives only on your devices. Export a backup now and then, and use it to move to a new device."
          >
            <input
              type="file"
              accept=".json,application/json"
              ref={fileInputRef}
              onChange={handleImport}
              hidden
            />
            <Row title="Export backup" desc="Save every entry to a .json file">
              <button className="settings-btn" onClick={handleExport}>
                <UploadIcon size={16} />
                Export
              </button>
            </Row>
            <Row title="Restore from backup" desc="Add entries from an Ayame .json file">
              <button className="settings-btn" onClick={() => fileInputRef.current?.click()}>
                <DownloadIcon size={16} />
                Choose file
              </button>
            </Row>
          </Section>

          <Section
            id="import"
            title="Import from other sites"
            description="You’ll see a preview before anything is saved."
          >
            <Row title="MyAnimeList" desc="From an exported .xml or .xml.gz list">
              <button className="settings-btn" onClick={() => setImportSource('mal')}>Import</button>
            </Row>
            <Row title="AniList" desc="From a public AniList username">
              <button className="settings-btn" onClick={() => setImportSource('anilist')}>Import</button>
            </Row>
          </Section>

          <Section id="about" title="About">
            <div className="settings-about">
              <img src="/icon.png" alt="" className="settings-about-icon" />
              <div className="setting-info">
                <span className="setting-title">Ayame</span>
                <span className="setting-desc">
                  {desktop ? 'Desktop app for Windows' : 'Web app'} · works fully offline
                </span>
              </div>
            </div>
          </Section>
        </div>
      </div>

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
