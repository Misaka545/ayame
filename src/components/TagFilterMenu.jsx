import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { tagKey } from '../lib/tags';

const MENU_WIDTH = 280;

/**
 * "# Tags" chip (styled like the other filter chips, so it can live in the
 * same scrolling strip) with a checklist popover of every library tag.
 * Entries matching ANY checked tag are shown. The popover is portalled with
 * fixed positioning so the strip's horizontal overflow can't clip it.
 */
export default function TagFilterMenu({ allTags, selected, onChange }) {
  const [pos, setPos] = useState(null); // null = closed
  const [query, setQuery] = useState('');
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const isOpen = pos !== null;

  const open = () => {
    const r = triggerRef.current.getBoundingClientRect();
    const width = Math.min(MENU_WIDTH, window.innerWidth - 16);
    setPos({
      top: r.bottom + 6,
      left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)),
      width,
    });
  };
  const close = () => setPos(null);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e) => {
      if (!menuRef.current?.contains(e.target) && !triggerRef.current?.contains(e.target)) setPos(null);
    };
    const onKey = (e) => e.key === 'Escape' && setPos(null);
    // The menu is anchored in viewport coordinates, so close it if the page moves
    const onMove = () => setPos(null);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, { passive: true });
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove);
    };
  }, [isOpen]);

  const selectedKeys = new Set(selected.map(tagKey));
  const toggle = (tag) =>
    onChange(selectedKeys.has(tagKey(tag)) ? selected.filter((t) => tagKey(t) !== tagKey(tag)) : [...selected, tag]);

  const q = query.trim().toLowerCase();
  const visible = q ? allTags.filter((t) => t.tag.toLowerCase().includes(q)) : allTags;
  const isActive = selected.length > 0;

  return (
    <>
      <button
        ref={triggerRef}
        className={`filter-tab ${isActive ? 'active' : ''}`}
        onClick={() => (isOpen ? close() : open())}
        aria-expanded={isOpen}
        aria-haspopup="true"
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
        <span className="filter-tab-label"># Tags</span>
        {isActive && <span className="filter-tab-count">{selected.length}</span>}
      </button>

      {createPortal(
        <AnimatePresence>
          {isOpen && (
            <motion.div
              ref={menuRef}
              className="tag-filter-menu"
              style={{ top: pos.top, left: pos.left, width: pos.width }}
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
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
