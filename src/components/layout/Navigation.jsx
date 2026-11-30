import { useEffect, useState } from 'react';
import { ChartIcon, HomeIcon, ListIcon, PlusIcon, SettingsIcon, SidebarIcon } from '../icons';
import { desktopWindow } from '../../lib/platform';

const TABS = [
  { key: 'dashboard', label: 'Home', Icon: HomeIcon },
  { key: 'collection', label: 'Library', Icon: ListIcon },
  { key: 'stats', label: 'Stats', Icon: ChartIcon },
  { key: 'settings', label: 'Settings', Icon: SettingsIcon },
];
const tab = (key) => TABS.find((t) => t.key === key);

// Windows-style caption glyphs, drawn on a 10px grid like the system ones
const Glyph = ({ children }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
    {children}
  </svg>
);

/**
 * Desktop app only: replaces the native Windows title bar. The empty area
 * drags the window (Windows handles double-click to maximise and snapping);
 * the buttons sit on the right
 * like everywhere else on Windows.
 */
export function TitleBar() {
  const [maximised, setMaximised] = useState(false);

  useEffect(() => {
    let alive = true;
    const update = () => desktopWindow.isMaximised().then((m) => alive && setMaximised(!!m));
    update();
    window.addEventListener('resize', update);
    return () => {
      alive = false;
      window.removeEventListener('resize', update);
    };
  }, []);

  return (
    <header className="titlebar">
      <div className="titlebar-brand">
        <img src="/icon.png" alt="" />
        <span>Ayame</span>
      </div>
      <div className="titlebar-controls">
        <button type="button" onClick={desktopWindow.minimise} aria-label="Minimise" title="Minimise">
          <Glyph><line x1="0" y1="5.5" x2="10" y2="5.5" /></Glyph>
        </button>
        <button
          type="button"
          onClick={desktopWindow.toggleMaximise}
          aria-label={maximised ? 'Restore' : 'Maximise'}
          title={maximised ? 'Restore' : 'Maximise'}
        >
          {maximised ? (
            <Glyph><rect x="0.5" y="2.5" width="7" height="7" /><path d="M2.5 2.5V0.5h7v7h-2" /></Glyph>
          ) : (
            <Glyph><rect x="0.5" y="0.5" width="9" height="9" /></Glyph>
          )}
        </button>
        <button type="button" className="titlebar-close" onClick={desktopWindow.close} aria-label="Close" title="Close">
          <Glyph><path d="M0.5 0.5l9 9M9.5 0.5l-9 9" /></Glyph>
        </button>
      </div>
    </header>
  );
}

/**
 * Desktop/tablet navigation: always visible on the left. It can shrink to an
 * icon rail (remembered), and does so on its own on narrower windows.
 */
export function Sidebar({ activeTab, onNavigate, onAdd, collapsed, onToggleCollapsed, showBrand }) {
  const item = ({ key, label, Icon }) => (
    <button
      key={key}
      type="button"
      className={`sidebar-item ${activeTab === key ? 'active' : ''}`}
      onClick={() => onNavigate(key)}
      aria-current={activeTab === key ? 'page' : undefined}
      title={collapsed ? label : undefined}
    >
      <Icon size={19} />
      <span className="sidebar-label">{label}</span>
    </button>
  );

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''}`} aria-label="Main">
      {showBrand && (
        <div className="sidebar-brand">
          <img src="/icon.png" alt="" />
          <span className="sidebar-label">Ayame</span>
        </div>
      )}

      <button type="button" className="sidebar-add" onClick={onAdd} title={collapsed ? 'New entry' : undefined}>
        <PlusIcon size={18} strokeWidth={2.4} />
        <span className="sidebar-label">New entry</span>
      </button>

      <nav className="sidebar-nav">
        {['dashboard', 'collection', 'stats'].map((key) => item(tab(key)))}
      </nav>

      <div className="sidebar-footer">
        {item(tab('settings'))}
        <button
          type="button"
          className="sidebar-item sidebar-collapse"
          onClick={onToggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <SidebarIcon size={19} />
          <span className="sidebar-label">Collapse</span>
        </button>
      </div>
    </aside>
  );
}

// Phone bottom tab bar with an Add button in the middle.
export function MobileNav({ activeTab, onNavigate, onAdd }) {
  const navButton = ({ key, label, Icon }) => (
    <button
      key={key}
      className={`bottom-nav-item ${activeTab === key ? 'active' : ''}`}
      onClick={() => onNavigate(key)}
    >
      <Icon />
      <span>{label}</span>
    </button>
  );

  return (
    <nav className="mobile-bottom-nav">
      {navButton(tab('dashboard'))}
      {navButton(tab('collection'))}
      <button className="bottom-nav-item" onClick={onAdd}>
        <PlusIcon />
        <span>Add</span>
      </button>
      {navButton(tab('stats'))}
      {navButton(tab('settings'))}
    </nav>
  );
}

// Small logo + title used at the top of mobile views.
export function MobileBrand() {
  return (
    <div className="flex items-center gap-2">
      <img src="/icon.png" alt="Ayame Logo" style={{ width: '24px', height: '24px', objectFit: 'contain' }} />
      <h1 className="app-title" style={{ fontSize: '1.2rem', margin: 0 }}>Ayame</h1>
    </div>
  );
}
