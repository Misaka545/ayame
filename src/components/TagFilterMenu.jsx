import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { tagKey } from '../lib/tags';

/**
 * "Tags" button with a popover checklist of every library tag.
 * Entries matching ANY checked tag are shown.
 */
export default function TagFilterMenu({ allTags, selected, onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setIsOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setIsOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [isOpen]);

  const selectedKeys = new Set(selected.map(tagKey));
  const toggle = (tag) =>
    onChange(selectedKeys.has(tagKey(tag)) ? selected.filter((t) => tagKey(t) !== tagKey(tag)) : [...selected, tag]);

  const q = query.trim().toLowerCase();
  const visible = q ? allTags.filter((t) => t.tag.toLowerCase().includes(q)) : allTags;

  return (
    <div className="tag-filter" ref={ref}>
      <button
        className={`filter-tab tag-filter-trigger ${selected.length ? 'active' : ''}`}
        onClick={() => setIsOpen((o) => !o)}
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <span className="filter-tab-label"># Tags</span>
        {selected.length > 0 && <span className="filter-tab-count">{selected.length}</span>}
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="tag-filter-menu"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
          >
            {allTags.length === 0 ? (
              <p className="tag-filter-empty">No tags yet. Add tags when creating or editing an entry.</p>
            ) : (
              <>
                {allTags.length > 8 && (
                  <input
                    className="tag-filter-search"
                    placeholder="Find a tag…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    autoFocus
                    aria-label="Find a tag"
                  />
                )}
                <ul className="tag-filter-list">
                  {visible.map(({ tag, count }) => {
                    const checked = selectedKeys.has(tagKey(tag));
                    return (
                      <li key={tag}>
                        <label className={`tag-filter-option ${checked ? 'checked' : ''}`}>
                          <input type="checkbox" checked={checked} onChange={() => toggle(tag)} />
                          <span className="tag-filter-name">{tag}</span>
                          <span className="tag-filter-count">{count}</span>
                        </label>
                      </li>
                    );
                  })}
                  {visible.length === 0 && <li className="tag-filter-empty">No matching tags</li>}
                </ul>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
