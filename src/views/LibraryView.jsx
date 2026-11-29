import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import TrackerItem from '../components/TrackerItem';
import FilterMenu from '../components/library/FilterMenu';
import FilterSheet from '../components/library/FilterSheet';
import { CloseIcon, SearchIcon } from '../components/icons';
import {
  STATUS_FILTERS, TYPE_FILTERS, SORT_OPTIONS,
  countByFilter, filterAndSortItems,
} from '../lib/items';
import { collectTags } from '../lib/tags';
import { scrollToTop } from '../lib/smoothScroll';
import './LibraryView.css';

// Animation tuning
const EASE_OUT_EXPO = [0.16, 1, 0.3, 1];
const LAYOUT_SPRING = { type: 'spring', stiffness: 420, damping: 38, mass: 0.9 };
const LIST_ITEM_VARIANTS = {
  hidden: { opacity: 0 },
  visible: (index) => ({
    opacity: 1,
    transition: { duration: 0.45, ease: EASE_OUT_EXPO, delay: (index % 6) * 0.04 },
  }),
  exit: { opacity: 0, transition: { duration: 0.15, ease: 'easeIn' } },
};

const FilterIcon = () => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="4" y1="6" x2="20" y2="6" /><line x1="7" y1="12" x2="17" y2="12" /><line x1="10" y1="18" x2="14" y2="18" />
  </svg>
);

const SortIcon = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" />
  </svg>
);

// Changing filter/sort while scrolled down glides back to the top of the list
function scrollListToTopIfNeeded() {
  if (window.scrollY > 120) scrollToTop({ smooth: true });
}

/**
 * Library tab: search, status tabs, type/tag filters, sort, and the card grid.
 * `view` ({ statuses, types, tags, search, sortBy }) lives in App so it
 * survives tab switches and is remembered between visits.
 */
export default function LibraryView({ items, loading, view, onViewChange, isMobile, onUpdate, onDelete, tagSuggestions }) {
  const { statuses, types, tags, search, sortBy } = view;
  const [isStuck, setIsStuck] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  // Only a shadow changes when the toolbar sticks: its height never changes,
  // so the page can't jump while scrolling.
  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setIsStuck(window.scrollY > 64));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const counts = useMemo(() => countByFilter(items), [items]);
  // Status tab numbers follow the search, type and tag filters
  const statusCounts = useMemo(
    () => countByFilter(filterAndSortItems(items, { ...view, statuses: [] })),
    [items, view]
  );
  const allTags = useMemo(() => collectTags(items), [items]);
  const displayItems = useMemo(() => filterAndSortItems(items, view), [items, view]);

  const typeOptions = TYPE_FILTERS.map((f) => ({ value: f.key, label: f.label, count: counts[f.key] || 0 }));
  const tagOptions = allTags.map((t) => ({ value: t.tag, label: t.tag, count: t.count }));
  const sortOptions = SORT_OPTIONS;
  const activeStatus = statuses[0] ?? 'all';
  const extraFilters = types.length + tags.length;

  const update = (patch) => {
    onViewChange({ ...view, ...patch });
    scrollListToTopIfNeeded();
  };
  const setSearch = (value) => onViewChange({ ...view, search: value });
  const clearExtra = () => update({ types: [], tags: [] });

  const selectStatus = (key, e) => {
    update({ statuses: key === 'all' ? [] : [key] });
    // Keep the tapped tab in view when the tab strip scrolls (phones)
    const btn = e?.currentTarget;
    const strip = btn?.parentElement;
    if (btn && strip && strip.scrollWidth > strip.clientWidth) {
      strip.scrollTo({ left: btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2, behavior: 'smooth' });
    }
  };

  const statusTabs = [{ key: 'all', label: 'All' }, ...STATUS_FILTERS];

  return (
    <div className="fade-in library-view">
      <header className="content-container library-header">
        <h2 className="library-title heading-serif">Library</h2>
        {!loading && (
          <p className="library-subtitle" aria-live="polite">
            {displayItems.length === items.length
              ? `${items.length} ${items.length === 1 ? 'entry' : 'entries'}`
              : `Showing ${displayItems.length} of ${items.length}`}
          </p>
        )}
      </header>

      <div className={`library-toolbar ${isStuck ? 'is-stuck' : ''}`}>
        <div className="content-container">
          <div className="toolbar-row">
            <label className="library-search">
              <SearchIcon size={17} />
              <input
                id="search-input"
                type="search"
                placeholder="Search titles, aliases, tags…"
                aria-label="Search library"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
              />
              {search && (
                <button type="button" className="library-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
                  <CloseIcon size={14} strokeWidth={2.5} />
                </button>
              )}
            </label>

            {isMobile ? (
              <button
                type="button"
                className={`filter-btn filter-btn-icon ${extraFilters ? 'active' : ''}`}
                onClick={() => setSheetOpen(true)}
                aria-label={extraFilters ? `Filters, ${extraFilters} on` : 'Filters'}
              >
                <FilterIcon />
                {extraFilters > 0 && <span className="filter-btn-badge">{extraFilters}</span>}
              </button>
            ) : (
              <>
                <FilterMenu label="Type" options={typeOptions} selected={types} onChange={(v) => update({ types: v })} />
                <FilterMenu
                  label="Tags"
                  options={tagOptions}
                  selected={tags}
                  onChange={(v) => update({ tags: v })}
                  searchable
                  emptyText="No tags yet. Add tags when creating or editing an entry."
                />
                {extraFilters > 0 && (
                  <button type="button" className="toolbar-clear" onClick={clearExtra}>Clear</button>
                )}
                <div className="toolbar-spacer" />
                <FilterMenu
                  label="Sort"
                  options={sortOptions}
                  selected={sortBy}
                  onChange={(v) => update({ sortBy: v })}
                  multiple={false}
                  align="right"
                  prefix={<SortIcon />}
                />
              </>
            )}
          </div>

          <div className="status-tabs" role="tablist" aria-label="Status">
            {statusTabs.map(({ key, label }) => {
              const on = activeStatus === key;
              const count = key === 'all' ? statusCounts.all : statusCounts[key];
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  className={`status-tab ${on ? 'active' : ''}`}
                  onClick={(e) => selectStatus(key, e)}
                >
                  {label}
                  <span className="status-tab-count">{count || 0}</span>
                  {on && <motion.span layoutId="status-tab-indicator" className="status-tab-indicator" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="content-container">
        <div className="items-list" aria-busy={loading}>
          {loading ? (
            Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="lib-card lib-card-skeleton" style={{ animationDelay: `${i * 0.08}s` }} aria-hidden="true">
                <div className="lib-card-cover shimmer-loading" />
                <div className="lib-card-body">
                  <div className="skeleton-line shimmer-loading" style={{ width: '35%' }} />
                  <div className="skeleton-line shimmer-loading" style={{ width: '80%', height: '14px' }} />
                  <div className="skeleton-line shimmer-loading" style={{ width: '55%', marginTop: 'auto' }} />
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
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  transition={{ duration: 0.4, ease: EASE_OUT_EXPO, delay: 0.1 }}
                >
                  <h3 className="empty-title heading-serif">
                    {items.length === 0 ? 'Your library is empty' : 'Nothing matches'}
                  </h3>
                  <p className="empty-text">
                    {items.length === 0
                      ? 'Add your first entry with New entry.'
                      : 'Try another search, status or filter.'}
                  </p>
                  {items.length > 0 && (search || statuses.length > 0 || extraFilters > 0) && (
                    <button
                      type="button"
                      className="empty-reset"
                      onClick={() => update({ search: '', statuses: [], types: [], tags: [] })}
                    >
                      Show everything
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>

      {isMobile && (
        <FilterSheet
          open={sheetOpen}
          onClose={closeSheet}
          typeOptions={typeOptions}
          types={types}
          onTypes={(v) => update({ types: v })}
          tagOptions={tagOptions}
          tags={tags}
          onTags={(v) => update({ tags: v })}
          sortOptions={sortOptions}
          sortBy={sortBy}
          onSort={(v) => update({ sortBy: v })}
          resultCount={displayItems.length}
          onClear={() => update({ types: [], tags: [], sortBy: 'newest' })}
        />
      )}
    </div>
  );
}
