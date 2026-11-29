import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const Chevron = ({ open }) => (
  <svg
    className="filter-btn-chevron"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    style={{ transform: open ? 'rotate(180deg)' : 'none' }}
    aria-hidden="true"
  >
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

const Check = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

/**
 * Toolbar dropdown: a button that opens a list of options.
 * - multiple (default): checkboxes, `selected` is an array
 * - single: pick one, `selected` is a value; closes on pick
 * The menu hangs off the button (no portal), so it moves with the sticky
 * toolbar instead of closing whenever the page scrolls.
 */
export default function FilterMenu({
  label,
  options,
  selected,
  onChange,
  multiple = true,
  searchable = false,
  align = 'left',
  emptyText = 'Nothing to show',
  prefix,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const values = multiple ? selected : [selected];
  const isSelected = (v) => values.includes(v);
  const pick = (v) => {
    if (!multiple) {
      onChange(v);
      setOpen(false);
      return;
    }
    onChange(isSelected(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  };

  // Button text: "Type", "Type: Anime", "Type · 3"; single: "Sort: Newest"
  const chosen = options.filter((o) => isSelected(o.value));
  let text = label;
  if (!multiple) text = chosen[0]?.label ?? label;
  else if (chosen.length === 1) text = `${label}: ${chosen[0].label}`;
  else if (chosen.length > 1) text = `${label} · ${chosen.length}`;
  const active = multiple && chosen.length > 0;

  const q = query.trim().toLowerCase();
  const visible = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  return (
    <div className="filter-menu-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`filter-btn ${active ? 'active' : ''} ${open ? 'open' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
      >
        {prefix}
        <span className="filter-btn-text">{text}</span>
        <Chevron open={open} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            className={`filter-menu align-${align}`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14, ease: 'easeOut' }}
          >
            {searchable && options.length > 8 && (
              <input
                className="filter-menu-search"
                placeholder={`Find ${label.toLowerCase()}…`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
                aria-label={`Find ${label.toLowerCase()}`}
              />
            )}
            {options.length === 0 ? (
              <p className="filter-menu-empty">{emptyText}</p>
            ) : (
              <ul className="filter-menu-list" role={multiple ? 'menu' : 'listbox'} aria-label={label}>
                {visible.map((o) => {
                  const on = isSelected(o.value);
                  return (
                    <li key={o.value}>
                      <button
                        type="button"
                        className={`filter-option ${on ? 'checked' : ''}`}
                        role={multiple ? 'menuitemcheckbox' : 'option'}
                        aria-checked={multiple ? on : undefined}
                        aria-selected={multiple ? undefined : on}
                        onClick={() => pick(o.value)}
                      >
                        <span className={`filter-option-mark ${multiple ? 'box' : 'tick'}`}>{on && <Check />}</span>
                        <span className="filter-option-label">{o.label}</span>
                        {o.count != null && <span className="filter-option-count">{o.count}</span>}
                      </button>
                    </li>
                  );
                })}
                {visible.length === 0 && <li className="filter-menu-empty">No matches</li>}
              </ul>
            )}
            {multiple && chosen.length > 0 && (
              <button type="button" className="filter-menu-clear" onClick={() => onChange([])}>
                Clear {label.toLowerCase()}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
