import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import TrackerItem from '../components/TrackerItem';
import FilterMenu from '../components/library/FilterMenu';
import FilterSheet from '../components/library/FilterSheet';
import { CloseIcon, SearchIcon } from '../components/icons';
import {
  STATUS_FILTERS, TYPE_FILTERS, SORT_OPTIONS,
  countByFilter, filterAndSortItems, filterItems,
} from '../lib/items';
import { collectTags } from '../lib/tags';
import { scrollToTop } from '../lib/smoothScroll';
import './LibraryView.css';

// Reordering: cards glide to their new place with one eased tween (no
// spring wobble); cards leaving/arriving fade and scale a touch.
const EASE_OUT_EXPO = [0.16, 1, 0.3, 1];
const MOVE = { duration: 0.42, ease: [0.22, 1, 0.36, 1] };
const CARD_MOTION = {
  initial: { opacity: 0, scale: 0.96 },
  animate: { opacity: 1, scale: 1, transition: { duration: 0.28, ease: 'easeOut', delay: 0.06 } },
  exit: { opacity: 0, scale: 0.96, transition: { duration: 0.16, ease: 'easeIn' } },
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

// Big libraries (e.g. a whole MyAnimeList import) render in pages as you
// scroll, so the first paint and every filter change stay quick.
const PAGE_SIZE = 60;

// Changing filter/sort while scrolled down jumps back to the top first, so the
// scroll and the card animation don't fight each other.
function scrollListToTopIfNeeded() {
  if (window.scrollY > 120) scrollToTop({ smooth: false });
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

  // Typing stays responsive: the list catches up with the search a beat later.
  const deferredSearch = useDeferredValue(search);
  const counts = useMemo(() => countByFilter(items), [items]);
  // Status tab numbers follow the search, type and tag filters
  const statusCounts = useMemo(
    () => countByFilter(filterItems(items, { types, tags, search: deferredSearch })),
    [items, types, tags, deferredSearch]
  );
  const allTags = useMemo(() => collectTags(items), [items]);
  const displayItems = useMemo(
    () => filterAndSortItems(items, { statuses, types, tags, search: deferredSearch, sortBy }),
    [items, statuses, types, tags, deferredSearch, sortBy]
  );

  // How many cards are rendered; back to one page whenever the result changes shape.
  const listKey = JSON.stringify([statuses, types, tags, deferredSearch, sortBy]);
  const [paging, setPaging] = useState({ key: listKey, limit: PAGE_SIZE });
  const limit = paging.key === listKey ? paging.limit : PAGE_SIZE;
  const shownItems = displayItems.length > limit ? displayItems.slice(0, limit) : displayItems;
  const hasMore = shownItems.length < displayItems.length;
  const sentinelRef = useRef(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setPaging({ key: listKey, limit: limit + PAGE_SIZE });
      },
      { rootMargin: '1200px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, listKey, limit]);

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
        <h2 className="library-title page-title">Library</h2>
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
            <AnimatePresence mode="popLayout" initial={false}>
              {displayItems.length > 0 ? (
                shownItems.map((item) => (
                  <motion.div
                    key={item.id}
                    className="item-motion"
                    layout
                    {...CARD_MOTION}
                    transition={{ layout: MOVE }}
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
        {hasMore && !loading && <div ref={sentinelRef} className="items-list-sentinel" aria-hidden="true" />}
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
