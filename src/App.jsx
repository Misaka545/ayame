import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import EntryForm from './components/EntryForm';
import ConfirmModal from './components/ConfirmModal';
import Toaster from './components/Toaster';
import { AppHeader, MobileNav, Sidebar } from './components/layout/Navigation';
import DashboardView from './views/DashboardView';
import LibraryView from './views/LibraryView';
import { useConfirm } from './hooks/useConfirm';
import { useItems } from './hooks/useItems';
import { useHistory } from './hooks/useHistory';
import { useToasts } from './hooks/useToasts';
import { useSync } from './hooks/useSync';
import { useTheme } from './hooks/useTheme';
import { useEdgeSwipe, useIsMobile } from './hooks/useLayout';
import { requestPersistentStorage } from './lib/db';
import { DEFAULT_LIBRARY_VIEW } from './lib/items';
import { collectTags, normalizeTags } from './lib/tags';
import { initSmoothScroll, destroySmoothScroll, scrollToTop, setScrollPausedByView } from './lib/smoothScroll';
import './App.css';

// Profile and Stats are visited less often, so each is split into its own chunk.
const ProfileView = lazy(() => import('./views/ProfileView'));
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
      statuses: list(saved.statuses),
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
  const { items, loading, addItem, updateItem, deleteItem, importItems } = useItems({ alert, toast });
  const history = useHistory();
  const { syncState, syncNow } = useSync({ showToast: toast.show });
  const { theme, toggleTheme } = useTheme();
  const isMobile = useIsMobile();

  const [activeTab, setActiveTab] = useState('dashboard');
  const [libraryView, setLibraryView] = useState(loadLibraryView);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const swipeHandlers = useEdgeSwipe({
    isOpen: isSidebarOpen,
    onOpen: () => setIsSidebarOpen(true),
    onClose: () => setIsSidebarOpen(false),
  });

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
  useEffect(() => {
    requestPersistentStorage();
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
      {!isMobile && (
        <Sidebar
          isOpen={isSidebarOpen}
          activeTab={activeTab}
          onNavigate={navigate}
          onClose={() => setIsSidebarOpen(false)}
        />
      )}

      <div className="app fade-in" {...swipeHandlers}>
        {!isMobile && (
          <AppHeader onOpenMenu={() => setIsSidebarOpen(true)} onNavigate={navigate} />
        )}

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
            onAdd={openAddModal}
            tagSuggestions={tagSuggestions}
          />
        )}

        {activeTab === 'stats' && (
          <Suspense fallback={null}>
            <StatsView items={items} history={history} />
          </Suspense>
        )}

        {activeTab === 'user' && (
          <Suspense fallback={null}>
            <ProfileView
              items={items}
              history={history}
              theme={theme}
              onToggleTheme={toggleTheme}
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
        prefillData={null}
        tagSuggestions={tagSuggestions}
      />

      <ConfirmModal {...confirmConfig} />
      <Toaster toasts={toast.toasts} onAction={toast.runAction} onDismiss={toast.dismiss} />
    </MotionConfig>
  );
}
