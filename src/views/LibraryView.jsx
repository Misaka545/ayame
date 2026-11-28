import { useMemo, useState } from 'react';
import { motion, AnimatePresence, LayoutGroup } from 'framer-motion';
import TrackerItem from '../components/TrackerItem';
import SortDropdown from '../components/SortDropdown';
import { MobileBrand } from '../components/layout/Navigation';
import { PlusIcon, SearchIcon } from '../components/icons';
import { FILTERS, SORT_OPTIONS, countByFilter, filterAndSortItems } from '../lib/items';
import { scrollToTop } from '../lib/smoothScroll';

// Animation tuning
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

// Changing filter/sort while scrolled down glides back to the top of the list
function scrollListToTopIfNeeded() {
  if (window.scrollY > 120) scrollToTop({ smooth: true });
}

/**
 * Library tab: search, filter tabs, sort, and the animated card grid.
 * `view` ({ filter, search, sortBy }) lives in App so it survives tab switches.
 */
export default function LibraryView({ items, loading, view, onViewChange, isMobile, onUpdate, onDelete, onAdd }) {
  const { filter, search, sortBy } = view;
  const [isMobileSearchActive, setIsMobileSearchActive] = useState(false);

  const filterCounts = useMemo(() => countByFilter(items), [items]);
  const displayItems = useMemo(() => filterAndSortItems(items, view), [items, view]);

  const setSearch = (value) => onViewChange({ ...view, search: value });

  const handleFilterChange = (key, e) => {
    if (key === filter) return;
    onViewChange({ ...view, filter: key });
    scrollListToTopIfNeeded();
    // Keep the chosen tab centred in the horizontally scrolling strip (mobile)
    const btn = e?.currentTarget;
    const strip = btn?.parentElement;
    if (btn && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollTo({ left: btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2, behavior: 'smooth' });
    }
  };

  const handleSortChange = (value) => {
    onViewChange({ ...view, sortBy: value });
    scrollListToTopIfNeeded();
  };

  return (
    <>
      <div className="fade-in">
        {/* Controls */}
        <div className="controls-area">
          <div className="content-container controls-inner">
            {(!isMobile || isMobileSearchActive || search) ? (
              <div className="search-container" style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%', gap: '0.5rem' }}>
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    id="search-input"
                    className="search-input"
                    type="text"
                    placeholder="Search series or aliases..."
                    aria-label="Search collection"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onBlur={() => {
                      if (!search) setIsMobileSearchActive(false);
                    }}
                    style={{ paddingRight: '2.5rem', width: '100%' }}
                    autoFocus={isMobile && isMobileSearchActive}
                  />
                  {search && (
                    <button
                      onMouseDown={(e) => {
                        e.preventDefault();
                        setSearch('');
                      }}
                      style={{
                        position: 'absolute', right: '1rem', top: '50%', transform: 'translateY(-50%)',
                        background: 'transparent', border: 'none', color: 'var(--text-muted)',
                        cursor: 'pointer', fontSize: '1rem', padding: '0.2rem'
                      }}
                      title="Clear search"
                      aria-label="Clear search"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-center w-full mb-2 mt-0" style={{ padding: '0 0.5rem' }}>
                <MobileBrand />
                <button
                  onClick={() => setIsMobileSearchActive(true)}
                  aria-label="Search"
                  style={{ background: 'transparent', border: 'none', color: 'var(--text-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <SearchIcon strokeWidth={2.5} />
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
            <SortDropdown value={sortBy} onChange={handleSortChange} options={SORT_OPTIONS} />
          </div>

          <div className="items-list" aria-busy={loading}>
            {loading ? (
              Array.from({ length: 6 }, (_, i) => (
                <div key={i} className="skeleton-card" style={{ animationDelay: `${i * 0.08}s` }} aria-hidden="true">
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
                      <TrackerItem item={item} onUpdate={onUpdate} onDelete={onDelete} />
                    </motion.div>
                  ))
                ) : (
                  <motion.div
                    key="empty"
                    className="empty-state"
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 } }}
                    transition={{ duration: 0.45, ease: EASE_OUT_EXPO, delay: 0.1 }}
                  >
                    <h3 className="empty-title heading-serif">No series found</h3>
                    <p className="empty-text">
                      {search || filter !== 'all'
                        ? 'Try adjusting your search or filters.'
                        : 'Your collection is empty. Tap + to add your first entry.'}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>
        </div>
      </div>

      {/* Add Media FAB (outside .fade-in so position: fixed is relative to the viewport) */}
      <button className="fab-add-button" onClick={onAdd} title="Add New Media" aria-label="Add new media">
        <PlusIcon strokeWidth={2.5} />
      </button>
    </>
  );
}
