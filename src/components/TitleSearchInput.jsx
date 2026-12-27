import { useEffect, useRef, useState } from 'react';
import { anilistCoverSize, searchAniList, describeMedia, toEntryFields } from '../lib/anilist';
import { bookToEntryFields, describeBook, openLibraryCoverSize, searchBooks } from '../lib/openLibrary';
import './TitleSearchInput.css';

const MIN_CHARS = 2;

const SOURCES = {
  anilist: {
    name: 'AniList',
    label: 'Anime & manga',
    debounce: 450,
    search: searchAniList,
    keyOf: (r) => r.id,
    fields: toEntryFields,
    describe: describeMedia,
    thumb: (url) => anilistCoverSize(url, 'medium'),
  },
  books: {
    name: 'Open Library',
    label: 'Books',
    debounce: 700, // a slower service that asks for fewer requests
    search: searchBooks,
    keyOf: (r) => r.key,
    fields: bookToEntryFields,
    describe: describeBook,
    thumb: (url) => openLibraryCoverSize(url, 'M'),
  },
};

/**
 * Title input with autocomplete. Typing shows matching anime and manga from
 * AniList, or books from Open Library (`source`: 'anilist' or 'books', which
 * the panel can switch). Picking one calls onSelect with fields ready to drop
 * into the entry form.
 */
export default function TitleSearchInput({ value, onChange, onSelect, source: sourceKey, onSourceChange, inputId, autoFocus }) {
  const source = SOURCES[sourceKey];
  const [isOpen, setIsOpen] = useState(false);
  const [results, setResults] = useState({ query: '', source: '', items: [] });
  const [loadingQuery, setLoadingQuery] = useState(null);
  const [error, setError] = useState(null);
  const [highlight, setHighlight] = useState(-1);
  const listId = `${inputId}-search-results`;
  const blurTimer = useRef(null);

  const query = value.trim();
  const canSearch = isOpen && query.length >= MIN_CHARS;

  useEffect(() => {
    if (!canSearch) return;
    const controller = new AbortController();
    const { search, debounce, name } = SOURCES[sourceKey];
    const timer = setTimeout(async () => {
      setLoadingQuery(query);
      try {
        const items = await search(query, { signal: controller.signal });
        setResults({ query, source: sourceKey, items });
        setError(null);
        setHighlight(-1);
      } catch (err) {
        if (err.name === 'AbortError') return;
        setError({ query, source: sourceKey, text: err.message || `${name} search failed.` });
      } finally {
        if (!controller.signal.aborted) setLoadingQuery(null);
      }
    }, debounce);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, canSearch, sourceKey]);

  useEffect(() => () => clearTimeout(blurTimer.current), []);

  // An error is about one search; the next one starts clean
  const failure = error?.query === query && error.source === sourceKey ? error.text : null;
  const found = results.source === sourceKey;
  const items = canSearch && found ? results.items : [];
  const isLoading = canSearch && (loadingQuery === query || !found || results.query !== query) && !failure;
  const showPanel = canSearch;

  const pick = (result) => {
    onSelect(source.fields(result));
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
        placeholder="Search or type a name..."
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
          {/* On top, where the phone keyboard never covers it */}
          <div className="search-bar">
            <div className="search-sources" role="group" aria-label="Search in">
              {Object.entries(SOURCES).map(([key, s]) => (
                <button
                  key={key}
                  type="button"
                  className={key === sourceKey ? 'active' : ''}
                  aria-pressed={key === sourceKey}
                  onClick={() => {
                    setHighlight(-1);
                    onSourceChange(key);
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <span>{isLoading && items.length > 0 ? 'Updating…' : source.name}</span>
          </div>
          {failure ? (
            <div className="anilist-status anilist-error">{failure}</div>
          ) : items.length > 0 ? (
            <ul className="anilist-results" id={listId} role="listbox">
              {items.map((result, i) => {
                const fields = source.fields(result);
                return (
                  <li
                    key={source.keyOf(result)}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === highlight}
                    className={`anilist-result ${i === highlight ? 'highlighted' : ''}`}
                    onMouseEnter={() => setHighlight(i)}
                    onClick={() => pick(result)}
                  >
                    {fields.coverUrl ? (
                      <img src={source.thumb(fields.coverUrl)} alt="" className="anilist-thumb" loading="lazy" />
                    ) : (
                      <div className="anilist-thumb anilist-thumb-empty" />
                    )}
                    <div className="anilist-result-text">
                      <span className="anilist-result-title">{fields.title}</span>
                      {fields.alias && <span className="anilist-result-alias">{fields.alias}</span>}
                      <span className="anilist-result-meta">{source.describe(result)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : isLoading ? (
            <div className="anilist-status">Searching {source.name}…</div>
          ) : (
            <div className="anilist-status">No matches on {source.name}. You can still add it manually.</div>
          )}
        </div>
      )}
    </div>
  );
}
