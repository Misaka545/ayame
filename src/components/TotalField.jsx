import { useId } from 'react';

const digits = (v) => v.replace(/[^0-9]/g, '');

/**
 * "How many are there?" for an entry: either a final total, or (for
 * something still coming out) an optional count released so far.
 * Values are strings while editing; the parent parses them on save.
 */
export default function TotalField({ unitLong, ongoing, onOngoingChange, total, onTotalChange, released, onReleasedChange }) {
  const id = useId();
  return (
    <div className="form-group total-field">
      <span className="elegant-label" id={`${id}-label`}>Length</span>
      <div className="total-mode" role="radiogroup" aria-labelledby={`${id}-label`}>
        <button type="button" role="radio" aria-checked={!ongoing} className={!ongoing ? 'active' : ''} onClick={() => onOngoingChange(false)}>
          Finished
        </button>
        <button type="button" role="radio" aria-checked={ongoing} className={ongoing ? 'active' : ''} onClick={() => onOngoingChange(true)}>
          Still releasing
        </button>
      </div>

      {ongoing ? (
        <div className="total-input-row">
          <input
            id={`${id}-released`}
            className="elegant-input total-input"
            inputMode="numeric"
            placeholder="—"
            value={released}
            onChange={(e) => onReleasedChange(digits(e.target.value))}
            aria-label={`${unitLong} out so far`}
          />
          <label htmlFor={`${id}-released`} className="total-hint">
            {unitLong} out so far <span>(optional — lets Ayame show how far behind you are)</span>
          </label>
        </div>
      ) : (
        <div className="total-input-row">
          <input
            id={`${id}-total`}
            className="elegant-input total-input"
            inputMode="numeric"
            placeholder="—"
            value={total}
            onChange={(e) => onTotalChange(digits(e.target.value))}
            aria-label={`Total ${unitLong}`}
          />
          <label htmlFor={`${id}-total`} className="total-hint">
            {unitLong} in total <span>(leave empty if you don't know)</span>
          </label>
        </div>
      )}
    </div>
  );
}
