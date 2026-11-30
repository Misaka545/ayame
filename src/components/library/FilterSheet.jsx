import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { lockScroll } from '../../lib/smoothScroll';
import { tagKey } from '../../lib/tags';

function ChipGroup({ options, isOn, onToggle, role = 'group', label }) {
  return (
    <div className="sheet-chips" role={role} aria-label={label}>
      {options.map((o) => {
        const on = isOn(o.value);
        return (
          <button
            key={o.value}
            type="button"
            className={`sheet-chip ${on ? 'active' : ''}`}
            aria-pressed={role === 'group' ? on : undefined}
            role={role === 'radiogroup' ? 'radio' : undefined}
            aria-checked={role === 'radiogroup' ? on : undefined}
            onClick={() => onToggle(o.value)}
          >
            {o.label}
            {o.count != null && <span className="sheet-chip-count">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Phone filters: a bottom sheet with type, tags and sort. Changes apply as
 * you tap, so the result count in the button is always live.
 */
export default function FilterSheet({
  open, onClose, typeOptions, types, onTypes, tagOptions, tags, onTags,
  sortOptions, sortBy, onSort, resultCount, onClear,
}) {
  const [tagQuery, setTagQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const unlock = lockScroll();
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      unlock();
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const toggleIn = (list, v, set) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const tagOn = new Set(tags.map(tagKey));
  const q = tagQuery.trim().toLowerCase();
  const shownTags = q ? tagOptions.filter((t) => t.label.toLowerCase().includes(q)) : tagOptions;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="filter-sheet-backdrop"
          onClick={onClose}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <motion.div
            className="filter-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Filters"
            onClick={(e) => e.stopPropagation()}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 420, damping: 40 }}
          >
            <div className="filter-sheet-grip" aria-hidden="true" />
            <header className="filter-sheet-header">
              <h2>Filters</h2>
              <button type="button" className="filter-sheet-reset" onClick={onClear}>Reset</button>
            </header>

            <div className="filter-sheet-body">
              <section>
                <h3>Type</h3>
                <ChipGroup label="Type" options={typeOptions} isOn={(v) => types.includes(v)} onToggle={(v) => toggleIn(types, v, onTypes)} />
              </section>

              <section>
                <h3>Tags</h3>
                {tagOptions.length === 0 ? (
                  <p className="filter-sheet-empty">No tags yet. Add tags when creating or editing an entry.</p>
                ) : (
                  <>
                    {tagOptions.length > 10 && (
                      <input
                        className="filter-menu-search"
                        placeholder="Find a tag…"
                        value={tagQuery}
                        onChange={(e) => setTagQuery(e.target.value)}
                        aria-label="Find a tag"
                      />
                    )}
                    <ChipGroup
                      label="Tags"
                      options={shownTags}
                      isOn={(v) => tagOn.has(tagKey(v))}
                      onToggle={(v) => onTags(tagOn.has(tagKey(v)) ? tags.filter((t) => tagKey(t) !== tagKey(v)) : [...tags, v])}
                    />
                  </>
                )}
              </section>

              <section>
                <h3>Sort by</h3>
                <ChipGroup label="Sort by" role="radiogroup" options={sortOptions} isOn={(v) => v === sortBy} onToggle={onSort} />
              </section>
            </div>

            <footer className="filter-sheet-footer">
              <button type="button" className="filter-sheet-done" onClick={onClose}>
                Show {resultCount} {resultCount === 1 ? 'entry' : 'entries'}
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
