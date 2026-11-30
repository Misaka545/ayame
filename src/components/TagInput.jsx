import { useId, useMemo, useRef, useState } from 'react';
import { MAX_TAGS, normalizeTag, normalizeTags, tagKey } from '../lib/tags';
import { CloseIcon } from './icons';
import './TagInput.css';

/**
 * Chip-style tag editor. Enter or comma adds the typed tag, Backspace on an
 * empty field removes the last one, and existing library tags are suggested.
 */
export default function TagInput({ value, onChange, suggestions = [], placeholder = 'Add a tag…' }) {
  const [draft, setDraft] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const inputRef = useRef(null);
  const listId = useId();

  const chosen = useMemo(() => new Set(value.map(tagKey)), [value]);
  const matches = useMemo(() => {
    const q = draft.trim().toLowerCase();
    return suggestions
      .filter((s) => !chosen.has(tagKey(s)) && (!q || s.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [suggestions, chosen, draft]);

  const add = (raw) => {
    const tag = normalizeTag(raw);
    setDraft('');
    setHighlight(-1);
    if (!tag || chosen.has(tagKey(tag)) || value.length >= MAX_TAGS) return;
    onChange(normalizeTags([...value, tag]));
  };

  const remove = (tag) => onChange(value.filter((t) => t !== tag));

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown' && matches.length) {
      e.preventDefault();
      setHighlight((h) => (h + 1) % matches.length);
    } else if (e.key === 'ArrowUp' && matches.length) {
      e.preventDefault();
      setHighlight((h) => (h <= 0 ? matches.length - 1 : h - 1));
    } else if (e.key === 'Enter' || e.key === ',') {
      // Don't submit the surrounding form while typing a tag
      if (draft.trim() || highlight >= 0) {
        e.preventDefault();
        add(highlight >= 0 ? matches[highlight] : draft);
      }
    } else if (e.key === 'Backspace' && !draft && value.length) {
      remove(value[value.length - 1]);
    } else if (e.key === 'Escape') {
      setHighlight(-1);
      inputRef.current?.blur();
    }
  };

  const showSuggestions = isFocused && matches.length > 0;

  return (
    <div className="tag-input">
      <div className="tag-input-box" onClick={() => inputRef.current?.focus()}>
        {value.map((tag) => (
          <span key={tag} className="tag-chip">
            {tag}
            <button
              type="button"
              className="tag-chip-remove"
              onClick={(e) => {
                e.stopPropagation();
                remove(tag);
              }}
              aria-label={`Remove tag ${tag}`}
            >
              <CloseIcon size={12} strokeWidth={2.5} />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          className="tag-input-field"
          value={draft}
          onChange={(e) => {
            // Typing or pasting "a, b" adds the finished parts as tags
            const parts = e.target.value.split(',');
            if (parts.length > 1) {
              const finished = parts.slice(0, -1).map(normalizeTag).filter(Boolean);
              if (finished.length) onChange(normalizeTags([...value, ...finished]));
              setDraft(parts[parts.length - 1]);
            } else {
              setDraft(e.target.value);
            }
            setHighlight(-1);
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => setIsFocused(true)}
          onBlur={() => {
            setIsFocused(false);
            if (draft.trim()) add(draft);
          }}
          placeholder={value.length ? '' : placeholder}
          enterKeyHint="enter"
          autoComplete="off"
          role="combobox"
          aria-expanded={showSuggestions}
          aria-controls={listId}
          aria-label="Tags"
          disabled={value.length >= MAX_TAGS}
        />
      </div>
      {showSuggestions && (
        <ul className="tag-suggestions" id={listId} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {matches.map((s, i) => (
            <li
              key={s}
              role="option"
              aria-selected={i === highlight}
              className={i === highlight ? 'highlighted' : ''}
              onMouseEnter={() => setHighlight(i)}
              onClick={() => add(s)}
            >
              {s}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
