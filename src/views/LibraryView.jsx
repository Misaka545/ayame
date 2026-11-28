import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import TrackerItem from '../components/TrackerItem';
import SortDropdown from '../components/SortDropdown';
import { MobileBrand } from '../components/layout/Navigation';
import TagFilterMenu from '../components/TagFilterMenu';
import { CloseIcon, PlusIcon, SearchIcon } from '../components/icons';
import {
  STATUS_FILTERS, TYPE_FILTERS, SORT_OPTIONS,
  countByFilter, filterAndSortItems, hasActiveFilters,
} from '../lib/items';
import { collectTags, tagKey } from '../lib/tags';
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
 * `view` ({ statuses, types, tags, search, sortBy }) lives in App so it
 * survives tab switches and is remembered between visits.
 */
export default function LibraryView({ items, loading, view, onViewChange, isMobile, onUpdate, onDelete, onAdd, tagSuggestions }) {
  const { tags, search, sortBy } = view;
  const [isMobileSearchActive, setIsMobileSearchActive] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  // Fold the search row away once the list is scrolled, so the sticky bar is
  // just the filter chips. Kept open while typing or when a search is applied.
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setIsScrolled(window.scrollY > 48));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  const isSearchFolded = isScrolled && !isSearchFocused && !search;

  const filterCounts = useMemo(() => countByFilter(items), [items]);
  const allTags = useMemo(() => collectTags(items), [items]);
  const displayItems = useMemo(() => filterAndSortItems(items, view), [items, view]);
  const filtersActive = hasActiveFilters(view);

  const setSearch = (value) => onViewChange({ ...view, search: value });

  // Toggle a chip within its group (statuses or types); groups combine with AND.
  const toggleFilter = (group, key, e) => {
    const current = view[group];
    const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    onViewChange({ ...view, [group]: next });
    scrollListToTopIfNeeded();
    // Keep the tapped chip in view in the horizontally scrolling strip (mobile)
    const btn = e?.currentTarget;
    const strip = btn?.closest('.filter-tabs');
    if (btn && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollTo({ left: btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2, behavior: 'smooth' });
    }
  };

  const setTagFilter = (next) => {
    onViewChange({ ...view, tags: next });
    scrollListToTopIfNeeded();
  };

  const clearFilters = () => {
    onViewChange({ ...view, statuses: [], types: [], tags: [] });
    scrollListToTopIfNeeded();
  };

  const renderChip = (group, { key, label }) => {
    const isActive = view[group].includes(key);
    return (
      <button
        key={key}
        aria-pressed={isActive}
        className={`filter-tab ${isActive ? 'active' : ''}`}
        onClick={(e) => toggleFilter(group, key, e)}
      >
        <AnimatePresence initial={false}>
          {isActive && (
            <motion.span
              className="filter-tab-pill"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            />
          )}
        </AnimatePresence>
        <span className="filter-tab-label">{label}</span>
        {filterCounts[key] > 0 && <span className="filter-tab-count">{filterCounts[key]}</span>}
      </button>
    );
  };

  const handleSortChange = (value) => {
    onViewChange({ ...view, sortBy: value });
    scrollListToTopIfNeeded();
  };

  return (
    <>
      <div className="fade-in">
        {/* Controls */}
        <div className={`controls-area ${isSearchFolded ? 'is-folded' : ''}`}>
          <div className="content-container controls-inner">
            <div className="search-fold" inert={isSearchFolded}>
            <div className="search-fold-inner">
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
                    onFocus={() => setIsSearchFocused(true)}
                    onBlur={() => {
                      setIsSearchFocused(false);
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
            </div>
            </div>

            <div className="filter-tabs" role="toolbar" aria-label="Filter collection">
                <button
                  className={`filter-tab ${filtersActive ? '' : 'active'}`}
                  aria-pressed={!filtersActive}
                  onClick={clearFilters}
                >
                  {!filtersActive && <span className="filter-tab-pill" />}
                  <span className="filter-tab-label">All</span>
                  {filterCounts.all > 0 && <span className="filter-tab-count">{filterCounts.all}</span>}
                </button>
                <span className="filter-divider" aria-hidden="true" />
                {STATUS_FILTERS.map((f) => renderChip('statuses', f))}
                <span className="filter-divider" aria-hidden="true" />
                {TYPE_FILTERS.map((f) => renderChip('types', f))}
                <span className="filter-divider" aria-hidden="true" />
                <TagFilterMenu allTags={allTags} selected={tags} onChange={setTagFilter} />
            </div>

            {(tags.length > 0 || filtersActive) && (
              <div className="active-filters">
                {tags.map((t) => (
                  <button key={tagKey(t)} className="active-filter-chip" onClick={() => setTagFilter(tags.filter((x) => x !== t))}>
                    #{t}
                    <CloseIcon size={12} strokeWidth={2.5} />
                  </button>
                ))}
                <button className="clear-filters" onClick={clearFilters}>Clear filters</button>
              </div>
            )}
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
                      <TrackerItem item={item} onUpdate={onUpdate} onDelete={onDelete} tagSuggestions={tagSuggestions} />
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
                      {search || filtersActive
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
