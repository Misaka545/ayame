import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import EntryForm from './components/EntryForm';
import ConfirmModal from './components/ConfirmModal';
import Toaster from './components/Toaster';
import { MobileNav, Sidebar, TitleBar } from './components/layout/Navigation';
import WindowScrollbar from './components/layout/WindowScrollbar';
import DashboardView from './views/DashboardView';
import LibraryView from './views/LibraryView';
import { useConfirm } from './hooks/useConfirm';
import { useItems } from './hooks/useItems';
import { useHistory } from './hooks/useHistory';
import { useToasts } from './hooks/useToasts';
import { useSync } from './hooks/useSync';
import { useAiring } from './hooks/useAiring';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { useHomeWidget } from './hooks/useHomeWidget';
import { useTheme } from './hooks/useTheme';
import { useIsMobile, useSidebarCollapsed } from './hooks/useLayout';
import { isDesktopApp } from './lib/platform';
import { pruneCovers, reconcileCoverInfo, requestPersistentStorage } from './lib/db';
import { enforceCoverLimit } from './lib/coverCache';
import { startArchiveWatcher } from './lib/coverArchive';
import { startLibraryBackupWatcher } from './lib/libraryBackup';
import { DEFAULT_LIBRARY_VIEW } from './lib/items';
import { collectTags, normalizeTags } from './lib/tags';
import { initSmoothScroll, destroySmoothScroll, scrollToTop, setScrollPausedByView } from './lib/smoothScroll';
import './App.css';

// Settings and Stats are visited less often, so each is split into its own chunk.
const SettingsView = lazy(() => import('./views/SettingsView'));
const StatsView = lazy(() => import('./views/StatsView'));

const VIEW_STORAGE_KEY = 'ayame-library-view';

// Restore the last used filters and sort (search is not remembered).
function loadLibraryView() {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_STORAGE_KEY) || 'null');
    if (!saved) return DEFAULT_LIBRARY_VIEW;
    const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
    return {
      ...DEFAULT_LIBRARY_VIEW,
      statuses: list(saved.statuses).slice(0, 1), // status is a single tab
      types: list(saved.types),
      tags: normalizeTags(saved.tags),
      sortBy: typeof saved.sortBy === 'string' ? saved.sortBy : DEFAULT_LIBRARY_VIEW.sortBy,
    };
  } catch {
    return DEFAULT_LIBRARY_VIEW;
  }
}

export default function App() {
  const { config: confirmConfig, confirm, alert } = useConfirm();
  const toast = useToasts();
  const { items, loading, addItem, updateItem, deleteItem, importItems } = useItems({ alert, showToast: toast.show });
  const history = useHistory();
  const { syncState, syncNow } = useSync({ showToast: toast.show });
  useAiring({ showToast: toast.show });
  useUpdateCheck({ showToast: toast.show });
  useHomeWidget({ items, loading, updateItem });
  const { theme, setTheme } = useTheme();
  const isMobile = useIsMobile();
  const sidebar = useSidebarCollapsed();
  const desktopApp = isDesktopApp();

  const [activeTab, setActiveTab] = useState('dashboard');
  const [libraryView, setLibraryView] = useState(loadLibraryView);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  useEffect(() => {
    const { statuses, types, tags, sortBy } = libraryView;
    try {
      localStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify({ statuses, types, tags, sortBy }));
    } catch {
      // Storage unavailable; filters just won't be remembered
    }
  }, [libraryView]);

  // Existing tags, most used first, offered as suggestions when tagging
  const tagSuggestions = useMemo(() => collectTags(items).map((t) => t.tag), [items]);

  // Data only lives on this device, so ask the browser not to evict it.
  // Also drop custom covers no entry uses any more (replaced or deleted), and
  // keep this device's covers within its space limit.
  useEffect(() => {
    requestPersistentStorage();
    reconcileCoverInfo()
      .then(pruneCovers)
      .then(enforceCoverLimit)
      .catch((err) => console.error('Could not tidy up covers:', err));
    // Keeps the Google Drive copies up to date, when Drive is connected.
    const stopCovers = startArchiveWatcher();
    const stopLibrary = startLibraryBackupWatcher();
    return () => {
      stopCovers();
      stopLibrary();
    };
  }, []);

  // Lenis smooth scrolling for the whole app (skipped for reduced-motion users)
  useEffect(() => {
    initSmoothScroll();
    return destroySmoothScroll;
  }, []);

  // The dashboard is a fixed-height carousel, so page scrolling is paused there
  useEffect(() => {
    setScrollPausedByView(activeTab === 'dashboard');
    return () => setScrollPausedByView(false);
  }, [activeTab]);

  const navigate = (tab) => {
    scrollToTop();
    setActiveTab(tab);
  };

  const openAddModal = () => setIsAddModalOpen(true);

  // Clicking a dashboard pick opens it in the Library
  const openItemInLibrary = (item) => {
    setLibraryView((v) => ({ ...v, statuses: [], types: [], tags: [], search: item.title }));
    navigate('collection');
  };

  return (
    <MotionConfig reducedMotion="user">
      {desktopApp && <TitleBar />}
      {desktopApp && <WindowScrollbar />}

      {!isMobile && (
        <Sidebar
          activeTab={activeTab}
          onNavigate={navigate}
          onAdd={openAddModal}
          collapsed={sidebar.collapsed}
          onToggleCollapsed={sidebar.toggle}
          showBrand={!desktopApp}
        />
      )}

      <div className={`app fade-in${isMobile ? '' : ' with-sidebar'}${sidebar.collapsed ? ' sidebar-collapsed' : ''}`}>

        {activeTab === 'dashboard' && (
          <DashboardView items={items} loading={loading} onAdd={openAddModal} onOpenItem={openItemInLibrary} />
        )}

        {activeTab === 'collection' && (
          <LibraryView
            items={items}
            loading={loading}
            view={libraryView}
            onViewChange={setLibraryView}
            isMobile={isMobile}
            onUpdate={updateItem}
            onDelete={deleteItem}
            tagSuggestions={tagSuggestions}
          />
        )}

        {activeTab === 'stats' && (
          <Suspense fallback={null}>
            <StatsView items={items} history={history} />
          </Suspense>
        )}

        {activeTab === 'settings' && (
          <Suspense fallback={null}>
            <SettingsView
              items={items}
              history={history}
              theme={theme}
              onSetTheme={setTheme}
              importItems={importItems}
              confirm={confirm}
              alert={alert}
              syncState={syncState}
              onSyncNow={() => syncNow()}
            />
          </Suspense>
        )}
      </div>

      {isMobile && (
        <MobileNav activeTab={activeTab} onNavigate={navigate} onAdd={openAddModal} />
      )}

      <EntryForm
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAdd={addItem}
        alert={alert}
        prefillData={null}
        tagSuggestions={tagSuggestions}
      />

      <ConfirmModal {...confirmConfig} />
      <Toaster toasts={toast.toasts} onAction={toast.runAction} onDismiss={toast.dismiss} />
    </MotionConfig>
  );
}
