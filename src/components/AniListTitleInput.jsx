import { useEffect, useRef, useState } from 'react';
import { anilistCoverSize, searchAniList, describeMedia, toEntryFields } from '../lib/anilist';
import './AniListTitleInput.css';

const DEBOUNCE_MS = 450;
const MIN_CHARS = 2;

/**
 * Title input with AniList autocomplete. Typing shows matching anime/manga;
 * picking one calls onSelect with fields ready to drop into the entry form.
 */
export default function AniListTitleInput({ value, onChange, onSelect, inputId, autoFocus }) {
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState({ query: '', items: [] });
  const [loadingQuery, setLoadingQuery] = useState(null);
  const [error, setError] = useState(null);
  const [highlight, setHighlight] = useState(-1);
  const listId = `${inputId}-anilist-results`;
  const blurTimer = useRef(null);

  const query = value.trim();
  const canSearch = isOpen && query.length >= MIN_CHARS;

  useEffect(() => {
    if (!canSearch) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingQuery(query);
      setError(null);
      try {
        const items = await searchAniList(query, { signal: controller.signal });
        setResults({ query, items });
        setHighlight(-1);
      } catch (err) {
        if (err.name === 'AbortError') return;
        setError(err.message || 'AniList search failed.');
      } finally {
        if (!controller.signal.aborted) setLoadingQuery(null);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, canSearch]);

  useEffect(() => () => clearTimeout(blurTimer.current), []);

  const items = canSearch ? results.items : [];
  const isLoading = canSearch && (loadingQuery === query || results.query !== query) && !error;
  const showPanel = canSearch && (items.length > 0 || isLoading || error || results.query === query);

  const pick = (media) => {
    onSelect(toEntryFields(media));
    setIsOpen(false);
    setHighlight(-1);
  };

  const handleKeyDown = (e) => {
    if (!showPanel || items.length === 0) {
      if (e.key === 'Escape' && isOpen) {
        // Close the suggestions only, not the dialog around this field
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlight((h) => (h + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => (h <= 0 ? items.length - 1 : h - 1));
    } else if (e.key === 'Enter' && highlight >= 0) {
      // Pick the highlighted result instead of submitting the form
      e.preventDefault();
      pick(items[highlight]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
    }
  };

  return (
    <div className="anilist-search">
      <input
        id={inputId}
        className="elegant-input"
        type="text"
        placeholder="Search AniList or type a name..."
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setIsOpen(true);
        }}
        onFocus={() => {
          clearTimeout(blurTimer.current);
          if (query.length >= MIN_CHARS) setIsOpen(true);
        }}
        // Delay closing so a tap on a result registers first
        onBlur={() => {
          blurTimer.current = setTimeout(() => setIsOpen(false), 150);
        }}
        onKeyDown={handleKeyDown}
        autoComplete="off"
        enterKeyHint="search"
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={!!showPanel}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={highlight >= 0 ? `${listId}-${highlight}` : undefined}
      />

      {showPanel && (
        <div className="anilist-panel" onMouseDown={(e) => e.preventDefault()}>
          {error ? (
            <div className="anilist-status anilist-error">{error}</div>
          ) : items.length > 0 ? (
            <ul className="anilist-results" id={listId} role="listbox">
              {items.map((media, i) => {
                const fields = toEntryFields(media);
                return (
                  <li
                    key={media.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === highlight}
                    className={`anilist-result ${i === highlight ? 'highlighted' : ''}`}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => pick(media)}
                  >
                    {fields.coverUrl ? (
                      <img src={anilistCoverSize(fields.coverUrl, 'medium')} alt="" className="anilist-thumb" loading="lazy" />
                    ) : (
                      <div className="anilist-thumb anilist-thumb-empty" />
                    )}
                    <div className="anilist-result-text">
                      <span className="anilist-result-title">{fields.title}</span>
                      {fields.alias && <span className="anilist-result-alias">{fields.alias}</span>}
                      <span className="anilist-result-meta">{describeMedia(media)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : isLoading ? (
            <div className="anilist-status">Searching AniList…</div>
          ) : (
            <div className="anilist-status">No matches on AniList. You can still add it manually.</div>
          )}
          <div className="anilist-footer">
            {isLoading && items.length > 0 ? 'Updating…' : 'Results from AniList'}
          </div>
        </div>
      )}
    </div>
  );
}
