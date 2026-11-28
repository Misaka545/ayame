import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { collection, onSnapshot, doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { db, auth, googleProvider } from './lib/firebase';
import EntryForm from './components/EntryForm';
import ConfirmModal from './components/ConfirmModal';
import TrackerItem from './components/TrackerItem';
import WindowFrame from './components/WindowFrame';
import SortDropdown from './components/SortDropdown';
import { FocusRail } from './components/FocusRail';
import { motion, AnimatePresence, LayoutGroup, MotionConfig } from 'framer-motion';
import { initSmoothScroll, destroySmoothScroll, scrollToTop, setScrollPausedByView } from './lib/smoothScroll';
import './App.css';

const VALID_STATUSES = ['watching', 'planned', 'completed', 'on-hold', 'dropped'];

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'watching', label: 'Active' },
  { key: 'completed', label: 'Finished' },
  { key: 'anime', label: 'Anime' },
  { key: 'manga', label: 'Manga' },
  { key: 'movie', label: 'Movie' },
  { key: 'magazine', label: 'Magazine' },
  { key: 'book', label: 'Book' },
];

// Library animation tuning
const EASE_OUT_EXPO = [0.16, 1, 0.3, 1];
const LAYOUT_SPRING = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 };
const LIST_ITEM_VARIANTS = {
  // Cards fade in place (no upward slide); cards revealed together are staggered
  hidden: { opacity: 0 },
  visible: (index) => ({
    opacity: 1,
    transition: { duration: 0.5, ease: EASE_OUT_EXPO, delay: (index % 6) * 0.05 },
  }),
  exit: { opacity: 0, scale: 0.92, transition: { duration: 0.2, ease: 'easeIn' } },
};
const RECOMMENDATION_COUNT = 10;

function loadTheme() {
  try {
    return localStorage.getItem('theme') || 'dark';
  } catch {
    return 'dark';
  }
}

// Deterministic hash so the recommendation set stays stable between renders
// and only changes when the user shuffles or items are added/removed.
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getAvatarUrl(user) {
  if (user?.photoURL) return user.photoURL;
  const name = encodeURIComponent(user?.displayName || 'User');
  return `https://ui-avatars.com/api/?name=${name}&background=random`;
}

function toPositiveInt(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Validate and normalise one imported entry; returns null if unusable.
function sanitizeImportedItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.title !== 'string' || !raw.title.trim()) return null;

  let id = raw.id ?? Date.now() + Math.floor(Math.random() * 1e6);
  if (String(id).includes('/')) id = Date.now() + Math.floor(Math.random() * 1e6);

  const total = toPositiveInt(raw.total);
  let current = parseInt(raw.current, 10);
  if (!Number.isFinite(current) || current < 0) current = 0;
  if (total && current > total) current = total;

  const rating = Math.min(5, Math.max(0, parseInt(raw.rating, 10) || 0));

  return {
    ...raw,
    id,
    title: raw.title.trim(),
    alias: typeof raw.alias === 'string' ? raw.alias.trim() : '',
    type: typeof raw.type === 'string' && raw.type ? raw.type : 'anime',
    status: VALID_STATUSES.includes(raw.status) ? raw.status : 'planned',
    current,
    total,
    rating,
    notes: typeof raw.notes === 'string' ? raw.notes : '',
  };
}

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [theme, setTheme] = useState(loadTheme);
  const [loading, setLoading] = useState(true);
  const [shuffleSeed, setShuffleSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);

  const [confirmConfig, setConfirmConfig] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
    onCancel: null,
    confirmText: 'OK',
    cancelText: 'Cancel'
  });

  const closeConfirm = useCallback(() => setConfirmConfig(prev => ({ ...prev, isOpen: false })), []);

  const confirmAction = (message, onConfirm, title = 'Confirm', confirmText = 'OK') => {
    setConfirmConfig({
      isOpen: true,
      title,
      message,
      onConfirm: () => {
        closeConfirm();
        onConfirm();
      },
      onCancel: closeConfirm,
      confirmText,
      cancelText: 'Cancel'
    });
  };

  const alertAction = useCallback((message, title = 'Notice') => {
    setConfirmConfig({
      isOpen: true,
      title,
      message,
      onConfirm: closeConfirm,
      onCancel: null,
      confirmText: 'OK',
      cancelText: null
    });
  }, [closeConfirm]);

  // Pick a stable pseudo-random subset of items based on the current seed.
  const recommendations = useMemo(() => {
    return items
      .map(item => ({ item, score: hashString(`${shuffleSeed}:${item.id}`) }))
      .sort((a, b) => a.score - b.score)
      .slice(0, RECOMMENDATION_COUNT)
      .map(({ item }) => item);
  }, [items, shuffleSeed]);

  const shuffleRecommendation = () => {
    setShuffleSeed(Math.floor(Math.random() * 1e9));
  };

  const focusRailItems = useMemo(() => recommendations.map(rec => ({
    id: rec.id,
    title: rec.title,
    imageSrc: rec.coverUrl || '',
    meta: rec.type,
  })), [recommendations]);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isMobileSearchActive, setIsMobileSearchActive] = useState(false);

  const handleFocusRailAdd = () => {
    setIsAddModalOpen(true);
  };

  const handleFocusRailItemClick = (item) => {
    // Switch to collection tab, reset filters, and set search to the item's title
    setActiveTab('collection');
    setFilter('all');
    setSearch(item.title);
    scrollToTop();
  };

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

  // Changing filter/sort while scrolled down glides back to the top of the list
  const scrollListToTopIfNeeded = () => {
    if (window.scrollY > 120) scrollToTop({ smooth: true });
  };

  const handleFilterChange = (key, e) => {
    if (key === filter) return;
    setFilter(key);
    scrollListToTopIfNeeded();
    // Keep the chosen tab centred in the horizontally scrolling strip (mobile)
    const btn = e?.currentTarget;
    const strip = btn?.parentElement;
    if (btn && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollTo({ left: btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2, behavior: 'smooth' });
    }
  };

  const handleSortChange = (value) => {
    setSortBy(value);
    scrollListToTopIfNeeded();
  };

  const [touchStart, setTouchStart] = useState(null);
  const [touchEnd, setTouchEnd] = useState(null);

  const onTouchStart = (e) => {
    setTouchEnd(null);
    setTouchStart({ x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY });
  };

  const onTouchMove = (e) => setTouchEnd({ x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY });

  const onTouchEndHandler = () => {
    if (!touchStart || !touchEnd) return;
    const distanceX = touchStart.x - touchEnd.x;
    const distanceY = touchStart.y - touchEnd.y;
    const isLeftSwipe = distanceX > 50;
    const isRightSwipe = distanceX < -50;
    
    if (Math.abs(distanceX) > Math.abs(distanceY)) {
      if (isRightSwipe && touchStart.x < 50) { 
        setIsSidebarOpen(true);
      } else if (isLeftSwipe && isSidebarOpen) { 
        setIsSidebarOpen(false);
      }
    }
  };

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Listen for auth state changes
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      // Reset per-user data whenever the signed-in account changes
      setItems([]);
      setLoading(!!currentUser);
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      if (error?.code === 'auth/popup-closed-by-user' || error?.code === 'auth/cancelled-popup-request') return;
      console.error('Login failed:', error);
      alertAction(
        error?.code === 'auth/popup-blocked'
          ? 'The sign-in popup was blocked. Please allow popups for this site and try again.'
          : 'Sign-in failed. Please check your connection and try again.',
        'Sign-in Error'
      );
    }
  };

  const handleLogout = async () => {
    confirmAction("Are you sure you want to sign out?", async () => {
      try {
        await signOut(auth);
      } catch (error) {
        console.error('Logout failed:', error);
      }
    }, 'Sign Out');
  };



  useEffect(() => {
    if (!user) return;
    const unsubscribe = onSnapshot(collection(db, 'users', user.uid, 'items'), (snapshot) => {
      const data = snapshot.docs.map(doc => ({
        ...doc.data(),
        id: doc.data().id || doc.id
      }));
      setItems(data);
      setLoading(false);
    }, (error) => {
      console.error("Firestore error:", error);
      alertAction("Error connecting to database. Please make sure Firestore is initialized and rules allow read/write.");
      setLoading(false);
    });

    return () => unsubscribe();
  }, [user, alertAction]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // Storage may be unavailable (private mode); theme still applies for this session
    }
    
    const metaTheme = document.getElementById('theme-color-meta');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#191a1c' : '#fcfbf9');
    }
  }, [theme]);

  const handleAdd = async (newItem) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'users', user.uid, 'items', newItem.id.toString()), {
        ...newItem,
        updatedAt: new Date().toISOString(),
      });
    } catch (e) {
      console.error("Error adding document: ", e);
      alertAction('Could not save this entry. If you attached a large cover image, try a smaller one.', 'Save Error');
    }
  };

  const handleUpdate = async (updated) => {
    if (!user) return;
    try {
      const finalUpdated = { ...updated, updatedAt: new Date().toISOString() };
      if (updated.total && updated.current >= updated.total && updated.status === 'watching') {
        finalUpdated.status = 'completed';
      }
      await setDoc(doc(db, 'users', user.uid, 'items', finalUpdated.id.toString()), finalUpdated);
    } catch (e) {
      console.error("Error updating document: ", e);
      alertAction('Could not save your changes. Please try again.', 'Save Error');
    }
  };

  const handleDelete = async (id) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'items', id.toString()));
    } catch (e) {
      console.error("Error deleting document: ", e);
      alertAction('Could not delete this entry. Please try again.', 'Delete Error');
    }
  };

  const fileInputRef = useRef(null);

  const handleExport = () => {
    confirmAction("Do you want to export your entire collection to a backup file?", () => {
      const dataStr = JSON.stringify(items, null, 2);
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ayame-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 'Export Backup');
  };

  const handleImport = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const importedData = JSON.parse(event.target.result);
        if (!Array.isArray(importedData)) {
          alertAction('Invalid JSON structure. Needs to be an array of tracker items.', 'Import Error');
          return;
        }
        const validItems = importedData.map(sanitizeImportedItem).filter(Boolean);
        const skipped = importedData.length - validItems.length;
        if (validItems.length === 0) {
          alertAction('No valid entries found in this file (each entry needs a title).', 'Import Error');
          return;
        }
        const skippedNote = skipped > 0 ? ` ${skipped} invalid entr${skipped === 1 ? 'y' : 'ies'} will be skipped.` : '';
        confirmAction(`Importing ${validItems.length} items to the cloud database. This will merge with existing online data.${skippedNote} Proceed?`, async () => {
          if (!user) return;
          try {
            // Firestore batches allow up to 500 writes; stay safely below that.
            for (let i = 0; i < validItems.length; i += 400) {
              const batch = writeBatch(db);
              for (const item of validItems.slice(i, i + 400)) {
                batch.set(doc(db, 'users', user.uid, 'items', String(item.id)), item);
              }
              await batch.commit();
            }
            alertAction(`Imported ${validItems.length} items.`, 'Success');
          } catch (e) {
            console.error('Import failed:', e);
            alertAction('Import failed partway through. Some items may not have been saved.', 'Import Error');
          }
        }, 'Import Storage');
      } catch {
        alertAction('Failed to parse JSON file.', 'Import Error');
      }
    };
    reader.readAsText(file);
    e.target.value = null;
  };

  // Number of entries behind each filter tab
  const filterCounts = useMemo(() => {
    const counts = { all: items.length };
    for (const i of items) {
      if (i.status === 'watching') counts.watching = (counts.watching || 0) + 1;
      if (i.status === 'completed') counts.completed = (counts.completed || 0) + 1;
      if (i.type) counts[i.type] = (counts[i.type] || 0) + 1;
    }
    return counts;
  }, [items]);

  const displayItems = useMemo(() => {
    let result = [...items];

    if (filter !== 'all' && filter !== 'watching' && filter !== 'completed') {
      result = result.filter((i) => i.type === filter);
    } else if (filter === 'watching') {
      result = result.filter((i) => i.status === 'watching');
    } else if (filter === 'completed') {
      result = result.filter((i) => i.status === 'completed');
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter((i) => (i.title || '').toLowerCase().includes(q) || (i.alias && i.alias.toLowerCase().includes(q)));
    }

    if (sortBy === 'newest') result.sort((a, b) => b.id - a.id);
    else if (sortBy === 'oldest') result.sort((a, b) => a.id - b.id);
    else if (sortBy === 'updated') result.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    else if (sortBy === 'title') result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    else if (sortBy === 'progress') {
      result.sort((a, b) => {
        const pa = a.total ? a.current / a.total : 0;
        const pb = b.total ? b.current / b.total : 0;
        if (pb !== pa) return pb - pa;
        return (b.current || 0) - (a.current || 0);
      });
    }
    else if (sortBy === 'rating') result.sort((a, b) => (b.rating || 0) - (a.rating || 0));

    return result;
  }, [items, filter, search, sortBy]);

  // Auth loading state
  if (authLoading) {
    return (
      <div style={{ 
        display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', 
        height: '100vh', width: '100vw', backgroundColor: 'var(--bg-main)' 
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem', animation: 'fadeIn 0.8s ease forwards' }}>
          <img 
            src="/icon.png" 
            alt="Loading Ayame..." 
            style={{ width: '72px', height: '72px', objectFit: 'contain', animation: 'float 3s ease-in-out infinite' }} 
          />
          <h1 className="app-title" style={{ fontSize: '1.8rem' }}>
          AyaMe
          </h1>
          <div className="shimmer-loading" style={{ width: '80px', height: '4px', borderRadius: '4px', marginTop: '1rem', opacity: 0.6 }}></div>
        </div>
      </div>
    );
  }

  // Login screen
  if (!user) {
    return (
      <div className="auth-screen">
        <div className="auth-background">
           <div className="auth-glow-1"></div>
           <div className="auth-glow-2"></div>
           <div className="auth-glow-3"></div>
           <div className="auth-grid"></div>
        </div>
        <motion.div 
          className="auth-card"
          initial={{ opacity: 0, y: 30, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="auth-logo-wrapper">
             <img src="/icon.png" alt="Ayame Logo" className="auth-logo-img" />
          </div>
          <h1 className="auth-title heading-serif">Ayame</h1>
          <p className="auth-subtitle">Your personal space to track, discover, and organize your favorite anime and manga collections.</p>
          
          <div className="auth-divider">
            <span>Get Started</span>
          </div>

          <button className="auth-google-btn" onClick={handleLogin}>
            <svg width="22" height="22" viewBox="0 0 48 48">
              <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
              <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
              <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
              <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
            </svg>
            Continue with Google
          </button>
          
          <p className="auth-footer">
            By continuing, you agree to our Terms of Service and Privacy Policy.
          </p>
        </motion.div>
      </div>
    );
  }



  return (
    <MotionConfig reducedMotion="user">
      {/* Sidebar Overlay - outside .app to avoid transform containing block */}
      {!isMobile && (
        <div 
          className={`sidebar-overlay ${isSidebarOpen ? 'visible' : ''}`} 
          onClick={() => setIsSidebarOpen(false)}
        ></div>
      )}

      {/* Sidebar - outside .app to avoid transform containing block */}
      {!isMobile && (
        <aside className={`sidebar ${isSidebarOpen ? 'open' : ''}`}>
          <div className="sidebar-header">
            <h2 className="heading-serif">Menu</h2>
            <button className="close-btn" onClick={() => setIsSidebarOpen(false)}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>
          
          <div className="sidebar-links">
            <button 
              className={`sidebar-tab ${activeTab === 'dashboard' ? 'active' : ''}`}
              onClick={() => { scrollToTop(); setActiveTab('dashboard'); setIsSidebarOpen(false); }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
              Home
            </button>
            <button 
              className={`sidebar-tab ${activeTab === 'collection' ? 'active' : ''}`}
              onClick={() => { scrollToTop(); setActiveTab('collection'); setIsSidebarOpen(false); }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>
              Library
            </button>
            <button 
              className={`sidebar-tab ${activeTab === 'user' ? 'active' : ''}`}
              onClick={() => { scrollToTop(); setActiveTab('user'); setIsSidebarOpen(false); }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
              Profile
            </button>
          </div>
        </aside>
      )}

      <div 
        className={`app fade-in`}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEndHandler}
      >

      {/* Header */}
      {!isMobile && (
        <header className="app-header">
          <div className={`header-content ${!isMobile ? 'desktop-header-layout' : ''}`} style={{ padding: '0 1.5rem' }}>
            <div className="header-left">
              {!isMobile && (
                <button className="hamburger-btn desktop-hamburger" onClick={() => setIsSidebarOpen(true)}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
                </button>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                {!isMobile && (
                  <img src="/icon.png" alt="Ayame Logo" style={{ width: '30px', height: '30px', objectFit: 'contain' }} />
                )}
                <h1 className="app-title">
                  Ayame
                </h1>
              </div>
            </div>
            
            {!isMobile && (
              <button 
                className="header-profile-btn fade-in" 
                onClick={() => { scrollToTop(); setActiveTab('user'); }}
              >
                <img src={getAvatarUrl(user)} alt="User" referrerPolicy="no-referrer" />
              </button>
            )}
          </div>
        </header>
      )}

      {activeTab === 'dashboard' && (
        <div className="fade-in" style={{ height: 'calc(100vh - 60px)', display: 'flex', flexDirection: 'column', margin: '0 -0.75rem', paddingBottom: 0 }}>
          {/* Discovery Section (Recommendation) */}
          {recommendations.length > 0 ? (
            <section className="discovery-section" style={{ flex: 1, margin: 0, overflow: 'hidden' }}>
              <FocusRail 
                items={focusRailItems} 
                onAddClick={handleFocusRailAdd}
                onItemClick={handleFocusRailItemClick}
                onShuffle={shuffleRecommendation}
                className="!h-full"
              />
            </section>
          ) : items.length === 0 && !loading ? (
            <div className="empty-dashboard" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '2rem', textAlign: 'center' }}>
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6 }}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}
              >
                <div style={{ 
                  width: '80px', height: '80px', borderRadius: '50%', background: 'var(--bg-input)', border: '1px solid var(--border-light)', 
                  display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '1.5rem', color: 'var(--surface-cream)'
                }}>
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 2L2 7l10 5 10-5-10-5z"></path>
                    <path d="M2 17l10 5 10-5"></path>
                    <path d="M2 12l10 5 10-5"></path>
                  </svg>
                </div>
                <h2 className="heading-serif" style={{ fontSize: 'clamp(2rem, 5vw, 2.5rem)', marginBottom: '1rem', color: 'var(--surface-cream)' }}>Welcome to Ayame</h2>
                <p style={{ color: 'var(--text-secondary)', maxWidth: '500px', marginBottom: '2.5rem', lineHeight: '1.6', fontSize: '1.1rem' }}>
                  Your personal, aesthetically pleasing media tracker. Start building your collection of anime, manga, books, and more.
                </p>
                <button
                  onClick={handleFocusRailAdd}
                  className="discovery-start-btn"
                  style={{ padding: '0.8rem 2rem', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                  Add Your First Media
                </button>
              </motion.div>
            </div>
          ) : (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
              <div className="shimmer-loading" style={{ width: '200px', height: '20px', borderRadius: '8px' }}></div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'collection' && (
        <>
          <div className="fade-in">
            {/* Controls */}
            <div className="controls-area">
              <div className="content-container controls-inner">
                {(!isMobile || isMobileSearchActive) ? (
                  <div className="search-container" style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%', gap: '0.5rem' }}>
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        id="search-input"
                        className="search-input"
                        type="text"
                        placeholder="Search series or aliases..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onBlur={() => {
                          if (!search) {
                            setIsMobileSearchActive(false);
                          }
                        }}
                        style={{ paddingRight: '2.5rem', width: '100%' }}
                        autoFocus={isMobile}
                      />
                      {search && (
                        <button
                          onMouseDown={(e) => {
                            e.preventDefault(); 
                            setSearch('');
                          }}
                          style={{
                            position: 'absolute',
                            right: '1rem',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'transparent',
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer',
                            fontSize: '1rem',
                            padding: '0.2rem'
                          }}
                          title="Clear search"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex justify-between items-center w-full mb-2 mt-0" style={{ padding: '0 0.5rem' }}>
                    <div className="flex items-center gap-2">
                      <img src="/icon.png" alt="Ayame Logo" style={{ width: '24px', height: '24px', objectFit: 'contain' }} />
                      <h1 className="app-title" style={{ fontSize: '1.2rem', margin: 0 }}>Ayame</h1>
                    </div>
                    <button 
                      onClick={() => setIsMobileSearchActive(true)}
                      style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    >
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="11" cy="11" r="8"></circle>
                        <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                      </svg>
                    </button>
                  </div>
                )}

              <LayoutGroup id="library-filters">
                <motion.div className="filter-tabs" layoutScroll role="tablist" aria-label="Filter collection">
                  {FILTERS.map((f) => {
                    const isActive = filter === f.key;
                    return (
                      <button
                        key={f.key}
                        role="tab"
                        aria-selected={isActive}
                        className={`filter-tab ${isActive ? 'active' : ''}`}
                        onClick={(e) => handleFilterChange(f.key, e)}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="filter-active-pill"
                            className="filter-tab-pill"
                            transition={{ type: 'spring', stiffness: 520, damping: 40 }}
                          />
                        )}
                        <span className="filter-tab-label">{f.label}</span>
                        {filterCounts[f.key] > 0 && (
                          <span className="filter-tab-count">{filterCounts[f.key]}</span>
                        )}
                      </button>
                    );
                  })}
                </motion.div>
              </LayoutGroup>
            </div>
          </div>

          {/* List Panel */}
          <div className="content-container">
            <div className="list-header" style={{ padding: '0 0.5rem' }}>
              <h2 className="list-title heading-serif">
                Collection
                {!loading && (
                  <span className="list-count-wrap" aria-live="polite">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={displayItems.length}
                        className="list-count"
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 10 }}
                        transition={{ duration: 0.22, ease: EASE_OUT_EXPO }}
                      >
                        {displayItems.length}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                )}
              </h2>
              <SortDropdown
                value={sortBy}
                onChange={handleSortChange}
                options={[
                  { value: 'newest', label: 'Recently Added' },
                  { value: 'updated', label: 'Recently Updated' },
                  { value: 'oldest', label: 'Oldest First' },
                  { value: 'title', label: 'Alphabetical' },
                  { value: 'progress', label: 'Highest Progress' },
                  { value: 'rating', label: 'Top Rated' }
                ]}
              />
            </div>

            {/* Items */}
            <div className="items-list" aria-busy={loading}>
              {loading ? (
                Array.from({ length: 6 }, (_, i) => (
                  <div
                    key={i}
                    className="skeleton-card"
                    style={{ animationDelay: `${i * 0.08}s` }}
                    aria-hidden="true"
                  >
                    <div className="skeleton-cover shimmer-loading" />
                    <div className="skeleton-lines">
                      <div className="skeleton-line shimmer-loading" style={{ width: '35%' }} />
                      <div className="skeleton-line shimmer-loading" style={{ width: '80%', height: '14px' }} />
                      <div className="skeleton-line shimmer-loading" style={{ width: '55%' }} />
                    </div>
                  </div>
                ))
              ) : (
                <AnimatePresence mode="popLayout">
                  {displayItems.length > 0 ? (
                    displayItems.map((item, index) => (
                      <motion.div
                        key={item.id}
                        className="item-motion"
                        layout="position"
                        custom={index}
                        variants={LIST_ITEM_VARIANTS}
                        initial="hidden"
                        whileInView="visible"
                        exit="exit"
                        viewport={{ once: true, amount: 0.15 }}
                        transition={{ layout: LAYOUT_SPRING }}
                      >
                        <TrackerItem
                          item={item}
                          onUpdate={handleUpdate}
                          onDelete={handleDelete}
                        />
                      </motion.div>
                    ))
                  ) : (
                    <motion.div
                      key="empty"
                      className="empty-state"
                      initial={{ opacity: 0, y: 16, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, transition: { duration: 0.15 } }}
                      transition={{ duration: 0.45, ease: EASE_OUT_EXPO, delay: 0.1 }}
                    >
                      <h3 className="empty-title heading-serif">No series found</h3>
                      <p className="empty-text">
                        {search || filter !== 'all'
                          ? 'Try adjusting your search or filters.'
                          : 'Your collection is empty. Tap + to add your first entry.'
                        }
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              )}
            </div>
          </div>
          </div>

          {/* Add Media FAB (Placed outside fade-in so position: fixed works relative to viewport) */}
          <button 
            className="fab-add-button" 
            onClick={() => setIsAddModalOpen(true)}
            title="Add New Media"
          >
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"></line>
              <line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
          </button>
        </>
      )}

      {activeTab === 'user' && (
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
                    <input 
                      type="checkbox" 
                      id="profile-theme-switch" 
                      checked={theme === 'dark'} 
                      onChange={() => setTheme(theme === 'light' ? 'dark' : 'light')} 
                    />
                    <div className="slider round"></div>
                  </label>
                </div>

                <h3 className="settings-heading">Data Management</h3>
                {/* Hidden File Input for Import (must live in the same tab as the Import button) */}
                <input
                  type="file"
                  accept=".json,application/json"
                  ref={fileInputRef}
                  onChange={handleImport}
                  style={{ display: 'none' }}
                />
                <div className="settings-action-row">
                  <button className="setting-action-btn" onClick={handleExport}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg>
                    Export Data
                  </button>
                  <button className="setting-action-btn" onClick={() => fileInputRef.current?.click()}>
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                    Import Data
                  </button>
                </div>

                <div className="settings-divider"></div>

                <button className="setting-action-btn danger-btn" onClick={handleLogout}>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                  Sign Out
                </button>
              </div>
            </div>
          </WindowFrame>
        </div>
      )}

    </div>

    {isMobile && (
      <nav className="mobile-bottom-nav">
        <button 
          className={`bottom-nav-item ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => { scrollToTop(); setActiveTab('dashboard'); }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline></svg>
          <span>Home</span>
        </button>
        <button 
          className={`bottom-nav-item ${activeTab === 'collection' ? 'active' : ''}`}
          onClick={() => { scrollToTop(); setActiveTab('collection'); }}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="8" y1="6" x2="21" y2="6"></line><line x1="8" y1="12" x2="21" y2="12"></line><line x1="8" y1="18" x2="21" y2="18"></line><line x1="3" y1="6" x2="3.01" y2="6"></line><line x1="3" y1="12" x2="3.01" y2="12"></line><line x1="3" y1="18" x2="3.01" y2="18"></line></svg>
          <span>Library</span>
        </button>
        <button 
          className="bottom-nav-item"
          onClick={() => setIsAddModalOpen(true)}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          <span>Add</span>
        </button>
        <button 
          className={`bottom-nav-item ${activeTab === 'user' ? 'active' : ''}`}
          onClick={() => { scrollToTop(); setActiveTab('user'); }}
        >
          <div className="bottom-nav-avatar">
            <img src={getAvatarUrl(user)} alt="User" referrerPolicy="no-referrer" />
          </div>
          <span>Profile</span>
        </button>
      </nav>
    )}

      <EntryForm 
        isOpen={isAddModalOpen} 
        onClose={() => setIsAddModalOpen(false)} 
        onAdd={handleAdd} 
        prefillData={null} 
      />

      <ConfirmModal
        isOpen={confirmConfig.isOpen}
        title={confirmConfig.title}
        message={confirmConfig.message}
        onConfirm={confirmConfig.onConfirm}
        onCancel={confirmConfig.onCancel}
        confirmText={confirmConfig.confirmText}
        cancelText={confirmConfig.cancelText}
      />
    </MotionConfig>
  );
}
