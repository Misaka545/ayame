import { useId } from 'react';
import { BOOK_UNITS, MEDIA_TYPES } from '../lib/mediaTypes';

const digits = (v) => v.replace(/[^0-9]/g, '');

/** Anime / Manga / Book / Movie. */
export function TypePicker({ type, onChange }) {
  return (
    <div className="form-group">
      <span className="elegant-label">Type</span>
      <div className="status-pills" role="radiogroup" aria-label="Type">
        {MEDIA_TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={type === t.value}
            className={`status-pill-btn ${type === t.value ? 'active' : ''}`}
            onClick={() => onChange(t.value)}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A book's author and what its progress counts (pages, chapters or volumes). */
export function BookFields({ unit, onUnitChange, author, onAuthorChange }) {
  const id = useId();
  return (
    <>
      <div className="form-group">
        <label className="elegant-label" htmlFor={`${id}-author`}>Author</label>
        <input
          id={`${id}-author`}
          className="elegant-input"
          value={author}
          onChange={(e) => onAuthorChange(e.target.value)}
          placeholder="Optional"
          autoComplete="off"
        />
      </div>
      <div className="form-group">
        <span className="elegant-label" id={`${id}-unit`}>Count progress in</span>
        <div className="total-mode" role="radiogroup" aria-labelledby={`${id}-unit`}>
          {BOOK_UNITS.map((u) => (
            <button
              key={u.value}
              type="button"
              role="radio"
              aria-checked={unit === u.value}
              className={unit === u.value ? 'active' : ''}
              onClick={() => onUnitChange(u.value)}
            >
              {u.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** A movie's running time in minutes (a string while editing). */
export function RuntimeField({ value, onChange }) {
  const id = useId();
  return (
    <div className="form-group total-field">
      <span className="elegant-label">Running time</span>
      <div className="total-input-row">
        <input
          id={`${id}-runtime`}
          className="elegant-input total-input"
          inputMode="numeric"
          placeholder="—"
          value={value}
          onChange={(e) => onChange(digits(e.target.value))}
          aria-label="Running time in minutes"
        />
        <label htmlFor={`${id}-runtime`} className="total-hint">
          minutes <span>(optional — adds up the hours you've watched)</span>
        </label>
      </div>
    </div>
  );
}

