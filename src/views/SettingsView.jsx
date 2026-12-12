import { useCallback, useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';
import ImportDialog from '../components/ImportDialog';
import SyncPanel from '../components/SyncPanel';
import DrivePanel from '../components/DrivePanel';
import EpisodesPanel from '../components/EpisodesPanel';
import { DownloadIcon, ExternalIcon, MoonIcon, SunIcon, UploadIcon } from '../components/icons';
import { backupBlob, buildBackup, parseBackup } from '../lib/backup';
import { getCoversInUse, getStorageBreakdown, getStorageInfo, pruneCovers, requestPersistentStorage, subscribe } from '../lib/db';
import { getCoverLimit, saveCoverLimitSetting } from '../lib/coverLimit';
import { enforceCoverLimit } from '../lib/coverCache';
import { isDesktopApp, isNativeApp, openExternal } from '../lib/platform';
import UpdateRow from '../components/UpdateRow';
import { getLenis } from '../lib/smoothScroll';
import './SettingsView.css';

const SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'episodes', label: 'New Episodes' },
  { id: 'sync', label: 'Devices & Sync' },
  { id: 'storage', label: 'Storage' },
  { id: 'drive', label: 'Google Drive' },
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
    {
      key: 'covers',
      label: 'Custom covers',
      // A phone may hold only some of the library's covers.
      count: breakdown.covers.inLibrary > breakdown.covers.count
        ? `${breakdown.covers.count} of ${breakdown.covers.inLibrary} on this device`
        : plural(breakdown.covers.count, 'cover', 'covers'),
      bytes: breakdown.covers.bytes,
    },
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

const breakdownTotal = (b) => (b ? b.covers.bytes + b.items.bytes + b.history.bytes : null);

function formatBytes(bytes) {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1).replace(/\.0$/, '')} GB`;
}

const GB = 1024 ** 3;
const LIMIT_PRESETS = [1, 2, 5, 10, 20, 50, 100].map((n) => n * GB);

// How much space covers may take on this phone/browser (see coverLimit.js).
function CoverLimitSelect({ info, onChange, disabled }) {
  const { setting, room } = info;
  const known = Number.isFinite(room);
  const value = setting.mode === 'custom' ? String(setting.bytes) : setting.mode;
  const presets = LIMIT_PRESETS.filter((b) => !known || b < room || b === setting.bytes);
  if (setting.mode === 'custom' && !presets.includes(setting.bytes)) presets.unshift(setting.bytes);
  return (
    <select
      className="settings-select"
      value={value}
      disabled={disabled}
      aria-label="Space for covers on this device"
      onChange={(e) => {
        const v = e.target.value;
        onChange(v === 'all' ? { mode: 'all' } : { mode: 'custom', bytes: Number(v) });
      }}
    >
      <option value="all">No limit</option>
      {presets.map((b) => (
        <option key={b} value={String(b)}>Up to {formatBytes(b)}</option>
      ))}
    </select>
  );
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

// One fact in About: label on the left, value on the right.
function AboutRow({ label, note, children }) {
  return (
    <div className="about-row">
      <span className="about-label">{label}</span>
      <span className="about-value">
        {children}
        {note && <span className="about-note">{note}</span>}
      </span>
    </div>
  );
}

function ExternalLink({ href, children }) {
  return (
    <button type="button" className="about-link" onClick={() => openExternal(href)}>
      {children}
      <ExternalIcon size={13} />
    </button>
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
  const [coverLimit, setCoverLimit] = useState(null);
  const [cleaning, setCleaning] = useState(false);
  const [importSource, setImportSource] = useState(null); // 'mal' | 'anilist' | null
  const desktop = isDesktopApp();
  const android = isNativeApp();
  const [activeSection, pinSection] = useActiveSection();

  // This device's storage. Refreshed whenever the library or its covers
  // change (sync, edits, imports, covers loaded or dropped, clean-up).
  const refreshStorage = useCallback(async () => {
    const [info, b, limit] = await Promise.all([
      getStorageInfo(),
      getStorageBreakdown().catch((err) => console.error('Storage breakdown failed:', err)),
      getCoverLimit({ hub: desktop }).catch((err) => console.error('Cover limit failed:', err)),
    ]);
    setStorage(info);
    if (b) setBreakdown(b);
    if (limit) setCoverLimit(limit);
  }, [desktop]);

  useEffect(() => {
    refreshStorage();
  }, [items, history, refreshStorage]);

  useEffect(() => {
    let timer = null;
    const unsubscribe = subscribe((scope) => {
      if (scope !== 'covers') return;
      clearTimeout(timer);
      timer = setTimeout(refreshStorage, 400); // covers arrive in bursts
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [refreshStorage]);

  const handleCoverLimit = async (setting) => {
    setCleaning(true);
    try {
      await saveCoverLimitSetting(setting);
      await enforceCoverLimit();
    } catch (err) {
      console.error('Could not change the cover limit:', err);
      alert('Nothing was changed.', 'Couldn’t change the limit', { tone: 'error' });
    } finally {
      await refreshStorage();
      setCleaning(false);
    }
  };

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
    confirm('Entries, progress history and custom covers, saved as a .json file.', async () => {
      try {
        const covers = await getCoversInUse();
        downloadBlob(backupBlob(buildBackup(items, history, covers)), `ayame-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`);
      } catch (err) {
        console.error('Export failed:', err);
        alert('Nothing was saved. Try again.', 'Couldn’t create the backup', { tone: 'error' });
      }
    }, 'Export backup?', 'Export');
  };

  const handlePersist = async () => {
    const granted = await requestPersistentStorage();
    setStorage(await getStorageInfo());
    if (!granted) {
      alert('Installing Ayame as an app (browser menu → Install) usually allows it. Until then, export backups now and then.', 'Browser said no', { tone: 'warning' });
    }
  };

  // Only removes covers no entry uses any more.
  const handleFreeUp = async () => {
    setCleaning(true);
    try {
      const { count, bytes } = await pruneCovers();
      await refreshStorage();
      if (count) alert(`Removed ${plural(count, 'unused cover', 'unused covers')}.`, `Freed ${formatBytes(bytes)}`, { tone: 'success' });
      else alert('There are no unused covers.', 'Nothing to clean up');
    } catch (err) {
      console.error('Clean-up failed:', err);
      alert('Nothing was changed.', 'Couldn’t free up space', { tone: 'error' });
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
        alert('This file isn’t valid JSON.', 'Can’t import', { tone: 'error' });
        return;
      }
      let backup;
      try {
        backup = parseBackup(importedData);
      } catch (err) {
        alert(err.message, 'Can’t import', { tone: 'error' });
        return;
      }
      const { items: validItems, history: validHistory, covers: validCovers, skipped } = backup;
      if (validItems.length === 0) {
        alert('No entries with a title were found in this file.', 'Can’t import', { tone: 'error' });
        return;
      }
      const what = validHistory.length
        ? `${plural(validItems.length, 'entry', 'entries')} and ${plural(validHistory.length, 'progress record', 'progress records')}`
        : plural(validItems.length, 'entry', 'entries');
      const skippedNote = skipped > 0 ? ` ${plural(skipped, 'invalid record is', 'invalid records are')} skipped.` : '';
      confirm(`Adds ${what}. Entries with the same ID are replaced.${skippedNote}`, async () => {
        try {
          await importItems(validItems, validHistory, validCovers);
          alert(`Added ${what}.`, 'Backup restored', { tone: 'success' });
        } catch (err) {
          console.error('Import failed:', err);
          alert('No changes were saved.', 'Import failed', { tone: 'error' });
        }
      }, 'Restore this backup?', 'Restore');
    };
    reader.readAsText(file);
  };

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
            <Row title="Theme">
              <ThemePicker theme={theme} onChange={onSetTheme} />
            </Row>
          </Section>

          <Section id="episodes" title="New Episodes">
            <EpisodesPanel alert={alert} />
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
            {/* What Ayame itself takes up on this device. */}
            <Row title="Space used" desc={formatBytes(storage?.usage ?? breakdownTotal(breakdown))} />
            {breakdown && <StorageBreakdown breakdown={breakdown} />}
            {/* The computer keeps every cover, so only other devices get a limit. */}
            {coverLimit && !desktop && (
              <Row
                title="Space for covers"
                desc={`${formatBytes(coverLimit.used)} used. ${coverLimit.setting.mode === 'custom'
                  ? 'Others'
                  : 'If the phone runs low, others'} load from your computer when shown.`}
              >
                <CoverLimitSelect info={coverLimit} onChange={handleCoverLimit} disabled={cleaning} />
              </Row>
            )}
            <Row title="Free up space" desc="Remove covers no entry uses">
              <button className="settings-btn" onClick={handleFreeUp} disabled={cleaning}>
                {cleaning ? 'Cleaning up…' : 'Clean up'}
              </button>
            </Row>
            {/* Apps keep their data until uninstalled; only a browser may evict it. */}
            {!(desktop || android) && (
              <Row
                title="Protected from cleanup"
                desc={storage?.persisted
                  ? 'Your library won’t be cleared automatically'
                  : 'The browser may clear data when the disk is low'}
              >
                {storage && !storage.persisted && (
                  <button className="settings-btn" onClick={handlePersist}>Protect</button>
                )}
                {storage?.persisted && <span className="settings-badge">Protected</span>}
              </Row>
            )}
          </Section>

          <Section id="drive" title="Google Drive" description="Encrypted copies of your covers and library in your own Drive.">
            <DrivePanel confirm={confirm} alert={alert} importItems={importItems} />
          </Section>

          <Section
            id="backup"
            title="Backup"
            description="Your library lives only on your devices."
          >
            <input
              type="file"
              accept=".json,application/json"
              ref={fileInputRef}
              onChange={handleImport}
              hidden
            />
            <Row title="Export backup" desc="Entries, history and covers as .json">
              <button className="settings-btn" onClick={handleExport}>
                <UploadIcon size={16} />
                Export
              </button>
            </Row>
            <Row title="Restore from backup" desc="From an Ayame .json file">
              <button className="settings-btn" onClick={() => fileInputRef.current?.click()}>
                <DownloadIcon size={16} />
                Choose file
              </button>
            </Row>
          </Section>

          <Section
            id="import"
            title="Import from other sites"
            description="You’ll see a preview first."
          >
            <Row title="MyAnimeList" desc="From an exported .xml or .xml.gz list">
              <button className="settings-btn" onClick={() => setImportSource('mal')}>Import</button>
            </Row>
            <Row title="AniList" desc="From a public AniList username">
              <button className="settings-btn" onClick={() => setImportSource('anilist')}>Import</button>
            </Row>
          </Section>

          <Section id="about" title="About">
            <div className="about-header">
              <img src="/icon.png" alt="" className="about-icon" />
              <div className="about-heading">
                <div className="about-name">
                  Ayame
                  <span className="about-version">v{version}</span>
                </div>
                <p className="about-tagline">A private tracker for anime, manga, films and books.</p>
              </div>
            </div>
            <UpdateRow />
            <AboutRow label="Platform">{desktop ? 'Windows' : android ? 'Android' : 'Web'}</AboutRow>
            <AboutRow
              label="Your data"
              note={desktop ? '%APPDATA%\\Ayame' : undefined}
            >
              {desktop ? 'On this computer' : android ? 'On this phone' : 'In this browser'}
            </AboutRow>
            <AboutRow label="Privacy">No account, no analytics</AboutRow>
            <AboutRow label="Title search">
              <ExternalLink href="https://anilist.co">AniList</ExternalLink>
            </AboutRow>
            <AboutRow label="Source code">
              <ExternalLink href="https://github.com/Misaka545/ayame">GitHub</ExternalLink>
            </AboutRow>
            <AboutRow label="License">MIT</AboutRow>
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
            alert(`${parts.join(', ')}.`, 'Import complete', { tone: 'success' });
          }}
        />
      )}
    </div>
  );
}
