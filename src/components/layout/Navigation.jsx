import { ChartIcon, CloseIcon, HomeIcon, ListIcon, MenuIcon, PlusIcon, SettingsIcon } from '../icons';

const TABS = [
  { key: 'dashboard', label: 'Home', Icon: HomeIcon },
  { key: 'collection', label: 'Library', Icon: ListIcon },
  { key: 'stats', label: 'Stats', Icon: ChartIcon },
  { key: 'settings', label: 'Settings', Icon: SettingsIcon },
];

// Desktop slide-in menu plus its dimmed backdrop.
// Rendered outside `.app` so its transform doesn't become their containing block.
export function Sidebar({ isOpen, activeTab, onNavigate, onClose }) {
  return (
    <>
      <div className={`sidebar-overlay ${isOpen ? 'visible' : ''}`} onClick={onClose} />
      <aside className={`sidebar ${isOpen ? 'open' : ''}`} aria-hidden={!isOpen}>
        <div className="sidebar-header">
          <h2 className="heading-serif">Menu</h2>
          <button className="close-btn" onClick={onClose} aria-label="Close menu">
            <CloseIcon />
          </button>
        </div>
        <nav className="sidebar-links">
          {TABS.map(({ key, label, Icon }) => (
            <button
              key={key}
              className={`sidebar-tab ${activeTab === key ? 'active' : ''}`}
              onClick={() => {
                onNavigate(key);
                onClose();
              }}
            >
              <Icon size={20} />
              {label}
            </button>
          ))}
        </nav>
      </aside>
    </>
  );
}

// Desktop top bar: menu button, logo, shortcut to Settings.
export function AppHeader({ onOpenMenu, onNavigate }) {
  return (
    <header className="app-header">
      <div className="header-content desktop-header-layout" style={{ padding: '0 1.5rem' }}>
        <div className="header-left">
          <button className="hamburger-btn desktop-hamburger" onClick={onOpenMenu} aria-label="Open menu">
            <MenuIcon strokeWidth={2.5} />
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <img src="/icon.png" alt="Ayame Logo" style={{ width: '30px', height: '30px', objectFit: 'contain' }} />
            <h1 className="app-title">Ayame</h1>
          </div>
        </div>
        <button className="header-settings-btn fade-in" onClick={() => onNavigate('settings')} aria-label="Settings" title="Settings">
          <SettingsIcon size={19} />
        </button>
      </div>
    </header>
  );
}

// Phone bottom tab bar with an Add button in the middle.
export function MobileNav({ activeTab, onNavigate, onAdd }) {
  const tab = (key) => TABS.find((t) => t.key === key);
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
