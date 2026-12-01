import { useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';
import ImportDialog from '../components/ImportDialog';
import SyncPanel from '../components/SyncPanel';
import { DownloadIcon, MoonIcon, SunIcon, UploadIcon } from '../components/icons';
import { backupBlob, buildBackup, parseBackup } from '../lib/backup';
import { getCoversInUse, getStorageBreakdown, getStorageInfo, pruneCovers, requestPersistentStorage } from '../lib/db';
import { isDesktopApp, isNativeApp, openExternal } from '../lib/platform';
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

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const plural = (n, one, many) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

// What takes up the space, biggest first.
function StorageBreakdown({ breakdown }) {
  const rows = [
    { key: 'covers', label: 'Custom covers', count: plural(breakdown.covers.count, 'cover', 'covers'), bytes: breakdown.covers.bytes },
    { key: 'items', label: 'Entries', count: plural(breakdown.items.count, 'entry', 'entries'), bytes: breakdown.items.bytes },
    { key: 'history', label: 'Progress history', count: plural(breakdown.history.count, 'record', 'records'), bytes: breakdown.history.bytes },
  ].sort((a, b) => b.bytes - a.bytes);
  return (
    <div className="setting-item setting-item-stack">
      <span className="setting-title">What uses it</span>
      <ul className="storage-breakdown">
        {rows.map((r) => (
          <li key={r.key}>
            <span className="storage-kind">
              {r.label}
              <span className="storage-count">{r.count}</span>
            </span>
            <span className="storage-size">{formatBytes(r.bytes)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

// Height of the desktop app's title bar (0 in browsers), for scroll offsets
function chromeTop() {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--titlebar-h')) || 0;
}

/**
 * Which section the reader is in, for the section index. A section clicked in
 * the index stays highlighted until the user scrolls by hand (it may be too
 * close to the bottom to ever reach the top of the window).
 */
function useActiveSection() {
  const [active, setActive] = useState(SECTIONS[0].id);
  const pinned = useRef(false);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinned.current) return;
      const doc = document.documentElement;
      const atBottom = window.innerHeight + window.scrollY >= doc.scrollHeight - 4;
      let current = SECTIONS[0].id;
      if (atBottom) {
        current = SECTIONS[SECTIONS.length - 1].id;
      } else {
        const line = chromeTop() + 140;
        for (const { id } of SECTIONS) {
          const el = document.getElementById(`settings-${id}`);
          if (el && el.getBoundingClientRect().top <= line) current = id;
        }
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const unpin = () => {
      pinned.current = false;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', unpin, { passive: true });
    window.addEventListener('touchstart', unpin, { passive: true });
    window.addEventListener('keydown', unpin);
    onScroll();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', unpin);
      window.removeEventListener('touchstart', unpin);
      window.removeEventListener('keydown', unpin);
    };
  }, []);

  const pin = (id) => {
    pinned.current = true;
    setActive(id);
  };

  return [active, pin];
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
  const [breakdown, setBreakdown] = useState(null);
  const [cleaning, setCleaning] = useState(false);
  const [importSource, setImportSource] = useState(null); // 'mal' | 'anilist' | null
  const desktop = isDesktopApp();
  const android = isNativeApp();
  const [activeSection, pinSection] = useActiveSection();

  // Refreshed whenever the library changes (sync, edits, imports, clean-up).
  useEffect(() => {
    let alive = true;
    getStorageInfo().then((info) => alive && setStorage(info));
    getStorageBreakdown().then((b) => alive && setBreakdown(b), (err) => console.error('Storage breakdown failed:', err));
    return () => { alive = false; };
  }, [items, history]);

  const jumpTo = (id) => (e) => {
    e.preventDefault();
    const target = document.getElementById(`settings-${id}`);
    if (!target) return;
    pinSection(id);
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(target, { offset: -(chromeTop() + 24) });
    else target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleExport = () => {
    confirm('Export your entries, progress history and custom covers to a backup file?', async () => {
      try {
        const covers = await getCoversInUse();
        downloadBlob(backupBlob(buildBackup(items, history, covers)), `ayame-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`);
      } catch (err) {
        console.error('Export failed:', err);
        alert('Could not create the backup file.', 'Export Backup');
      }
    }, 'Export Backup');
  };

  const handlePersist = async () => {
    const granted = await requestPersistentStorage();
    setStorage(await getStorageInfo());
    if (!granted) {
      alert('Your browser declined persistent storage. Installing Ayame as an app (browser menu → Install) usually allows it. Keep exporting backups regularly.', 'Storage');
    }
  };

  // Only removes covers no entry uses any more; covers in use are never touched.
  const handleFreeUp = async () => {
    setCleaning(true);
    try {
      const { count, bytes } = await pruneCovers();
      setStorage(await getStorageInfo());
      setBreakdown(await getStorageBreakdown());
      alert(
        count
          ? `Freed ${formatBytes(bytes)} by removing ${plural(count, 'cover', 'covers')} no entry uses any more.`
          : 'Nothing to clean up. Every stored cover belongs to an entry.',
        'Free Up Space'
      );
    } catch (err) {
      console.error('Clean-up failed:', err);
      alert('Could not free up space. Nothing was changed.', 'Free Up Space');
    } finally {
      setCleaning(false);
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
      let backup;
      try {
        backup = parseBackup(importedData);
      } catch (err) {
        alert(err.message, 'Import Error');
        return;
      }
      const { items: validItems, history: validHistory, covers: validCovers, skipped } = backup;
      if (validItems.length === 0) {
        alert('No valid entries found in this file (each entry needs a title).', 'Import Error');
        return;
      }
      const what = validHistory.length
        ? `${plural(validItems.length, 'entry', 'entries')} and ${plural(validHistory.length, 'progress record', 'progress records')}`
        : plural(validItems.length, 'entry', 'entries');
      const skippedNote = skipped > 0 ? ` ${plural(skipped, 'invalid record', 'invalid records')} will be skipped.` : '';
      confirm(`Import ${what} into this device's library? Entries and records with the same ID will be replaced.${skippedNote}`, async () => {
        try {
          await importItems(validItems, validHistory, validCovers);
          alert(`Imported ${what}.`, 'Success');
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
        <h2 className="settings-heading page-title">Settings</h2>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SECTIONS.map((s) => (
            <a
              key={s.id}
              href={`#settings-${s.id}`}
              onClick={jumpTo(s.id)}
              className={activeSection === s.id ? 'active' : ''}
              aria-current={activeSection === s.id ? 'location' : undefined}
            >
              {s.label}
            </a>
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
                  {formatBytes(storage?.usage)} used
                  {/* The quota is the browser engine's ceiling for this app, worked out
                      from the device's disk size; Ayame can't set it. */}
                  {storage?.quota ? ` · this device allows up to ${formatBytes(storage.quota)}` : ''}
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
            {breakdown && <StorageBreakdown breakdown={breakdown} />}
            <Row title="Free up space" desc="Removes covers left over from replaced or deleted entries. Covers in use stay full size.">
              <button className="settings-btn" onClick={handleFreeUp} disabled={cleaning}>
                {cleaning ? 'Cleaning up…' : 'Clean up'}
              </button>
            </Row>
            {/* Apps keep their data until uninstalled; only a browser may evict it. */}
            {!(desktop || android) && (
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
            )}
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
            <Row title="Export backup" desc="Save every entry, your progress history and custom covers to a .json file">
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
              <div className="settings-about-text">
                <span className="settings-about-name">Ayame</span>
                <span className="setting-desc">A private, offline tracker for anime, manga, films and books.</span>
              </div>
            </div>
            <dl className="settings-facts">
              <div>
                <dt>Version</dt>
                <dd>{version}</dd>
              </div>
              <div>
                <dt>Edition</dt>
                <dd>{desktop ? 'Windows desktop' : android ? 'Android' : 'Web'}</dd>
              </div>
              <div>
                <dt>Your data</dt>
                <dd>
                  {desktop
                    ? 'Stored on this computer, in %APPDATA%\\Ayame'
                    : android ? 'Stored in the app, on this phone' : 'Stored in this browser, on this device'}
                  <span className="settings-facts-note">No account, no tracking</span>
                </dd>
              </div>
              <div>
                <dt>Title search</dt>
                <dd>
                  <button type="button" className="settings-link" onClick={() => openExternal('https://anilist.co')}>
                    AniList
                  </button>
                </dd>
              </div>
              <div>
                <dt>License</dt>
                <dd>MIT</dd>
              </div>
            </dl>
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
