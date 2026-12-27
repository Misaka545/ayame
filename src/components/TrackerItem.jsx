import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { readCoverImage } from '../utils/coverImage';
import { lockScroll } from '../lib/smoothScroll';
import { useItemHistory } from '../hooks/useHistory';
import { formatRelativeTime } from '../lib/history';
import { normalizeTags } from '../lib/tags';
import { parseLength, progressInfo } from '../lib/items';
import TotalField from './TotalField';
import { BookFields, RuntimeField, TypePicker } from './TypeFields';
import {
  bookUnitOf, formatRuntime, isMovie, parseRuntime, statusLabel, statusesFor, timesWatched, typeLabel as labelOfType, unitsFor,
} from '../lib/mediaTypes';
import { openExternal } from '../lib/platform';
import { useCoverColor } from '../lib/coverColor';
import { hasCover, useCoverSrc, useNearViewport } from '../hooks/useCoverSrc';
import { Check, ExternalLink, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { CloseIcon } from './icons';
import TagInput from './TagInput';
import './EntryForm.css'; // shared form fields and chips
import './TrackerItem.css';

const STATUS_ORDER = ['watching', 'planned', 'completed', 'on-hold', 'dropped'];

// A movie's one button: mark it watched, then count each time it's watched again.
function movieStep(item, delta) {
  const times = timesWatched(item);
  if (delta > 0) {
    return times ? { ...item, rewatches: (item.rewatches || 0) + 1 } : { ...item, status: 'completed', rewatches: 0 };
  }
  if (times > 1) return { ...item, rewatches: times - 2 };
  if (times === 1) return { ...item, status: 'planned', rewatches: 0 };
  return null;
}

function MovieButton({ item, onUpdate, large = false }) {
  const watched = timesWatched(item) > 0;
  return (
    <div className={`stepper movie-stepper ${large ? 'stepper-large' : ''}`} onClick={(e) => e.stopPropagation()}>
      {large && (
        <button type="button" onClick={() => onUpdate(movieStep(item, -1))} disabled={!watched} aria-label={timesWatched(item) > 1 ? 'One time less' : 'Not watched'}>
          <StepGlyph />
        </button>
      )}
      <button
        type="button"
        className={watched ? '' : 'movie-mark'}
        onClick={() => onUpdate(movieStep(item, 1))}
        aria-label={watched ? 'Watched it again' : 'Mark as watched'}
        title={watched ? 'Watched it again' : 'Mark as watched'}
      >
        {watched ? <RotateCcw size={large ? 17 : 15} strokeWidth={2} aria-hidden="true" /> : <Check size={large ? 18 : 16} strokeWidth={2.2} aria-hidden="true" />}
      </button>
    </div>
  );
}

// The movie version of a card's progress line
function MovieLine({ item }) {
  const times = timesWatched(item);
  const runtime = formatRuntime(item.runtime);
  return (
    <div className="progress-line">
      <span className="progress-count">
        {times ? <strong>Watched</strong> : <span className="progress-total">Not watched yet</span>}
        {times > 1 && <span className="progress-total"> ×{times}</span>}
        {runtime && <span className="progress-unit"> · {runtime}</span>}
      </span>
    </div>
  );
}

const formatDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

const Star = ({ size = 12, filled = true }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
    <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26" />
  </svg>
);

// `lazy` (library cards): the image is loaded only while the card is near the
// screen and dropped again once it's far away, so a long library holds just
// the covers around the visible part in memory.
function Cover({ item, className, lazy = false }) {
  const ref = useRef(null);
  const near = useNearViewport(ref, lazy);
  const src = useCoverSrc(item, near);
  return (
    <div ref={ref} className={className}>
      {src ? (
        <img src={src} alt="" decoding="async" />
      ) : hasCover(item) ? null : (
        <span className="cover-fallback heading-serif" aria-hidden="true">{item.title.charAt(0).toUpperCase()}</span>
      )}
    </div>
  );
}

// Drawn rather than typed: text "−"/"+" sit off-centre in most fonts
const StepGlyph = ({ plus = false }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <line x1="2.5" y1="7" x2="11.5" y2="7" />
    {plus && <line x1="7" y1="2.5" x2="7" y2="11.5" />}
  </svg>
);

// Right side of a card's progress line
function ProgressTag({ info }) {
  if (info.total) return <span className="progress-pct">{Math.round(info.pct)}%</span>;
  if (info.released) {
    // A check rather than words: the count beside it needs the room
    return info.caughtUp
      ? (
        <span className="progress-tag progress-caught-up" title="Caught up" role="img" aria-label="Caught up">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 5.2 4.1 7.3 8 2.9" />
          </svg>
        </span>
      )
      : <span className="progress-pct">{info.behind} new</span>;
  }
  if (info.ongoing) return <span className="progress-tag">Ongoing</span>;
  return null;
}

// A page book's count on its card. Tap it to type the page you're on, which
// beats tapping +1 all evening; other entries open their details from there.
function PageCount({ current, onSet, children }) {
  const [mode, setMode] = useState('idle'); // 'idle' | 'editing' | 'done' (opened by keyboard: focus goes back)
  const [draft, setDraft] = useState('');
  const closed = useRef(false); // Enter also blurs the field; save only once
  const byKeyboard = useRef(false);

  if (mode !== 'editing') {
    return (
      <button
        type="button"
        className="progress-count page-count"
        autoFocus={mode === 'done'}
        onClick={(e) => {
          e.stopPropagation();
          closed.current = false;
          byKeyboard.current = e.detail === 0; // no mouse or finger behind it
          setDraft(String(current));
          setMode('editing');
        }}
        title="Type the page you're on"
        aria-label={`On page ${current}. Type another page`}
      >
        {children}
      </button>
    );
  }

  const close = (save, next) => {
    if (closed.current) return;
    closed.current = true;
    const page = parseInt(draft, 10);
    if (save && Number.isFinite(page)) onSet(page);
    setMode(next);
  };
  return (
    <span className="progress-count page-entry" onClick={(e) => e.stopPropagation()}>
      page{' '}
      <input
        inputMode="numeric"
        enterKeyHint="done"
        autoFocus
        value={draft}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
        onBlur={() => close(true, 'idle')}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return;
          // Or the same Enter would press the button that takes focus next
          e.preventDefault();
          close(e.key === 'Enter', byKeyboard.current ? 'done' : 'idle');
        }}
        aria-label="Page you're on"
      />
    </span>
  );
}

function Stepper({ item, onStep, large = false }) {
  const atMax = item.total && item.current >= item.total;
  return (
    <div className={`stepper ${large ? 'stepper-large' : ''}`} onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => onStep(-1)} disabled={item.current <= 0} aria-label="One less">
        <StepGlyph />
      </button>
      <button type="button" onClick={() => onStep(1)} disabled={atMax} aria-label="One more">
        <StepGlyph plus />
      </button>
      {/* Pages go by fast: a bigger step for books counted in pages */}
      {item.type === 'book' && bookUnitOf(item) === 'pages' && (
        <button type="button" className="step-ten" onClick={() => onStep(10)} disabled={atMax} aria-label="Ten pages more">
          +10
        </button>
      )}
    </div>
  );
}

function TrackerItem({ item, onUpdate, onDelete, tagSuggestions = [] }) {
  const [mode, setMode] = useState(null); // null | 'view' | 'edit'
  const isOpen = mode !== null;

  const typeLabel = labelOfType(item.type);
  const movie = isMovie(item);
  const { short: unitShort, long: unitLong } = unitsFor(item);
  const info = progressInfo(item);
  const progress = info.pct ?? 0;
  const status = STATUS_ORDER.includes(item.status) ? item.status : 'watching';

  // Progress bar fills in the first time the card is on screen
  const cardRef = useRef(null);
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    if (cardRef.current) observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, []);

  // The back button (or Android back gesture) closes the detail view
  const pushedState = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      pushedState.current = false;
      return;
    }
    if (!pushedState.current) {
      window.history.pushState({ modalOpen: item.id }, '');
      pushedState.current = true;
    }
    const onPop = () => {
      pushedState.current = false;
      setMode(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [isOpen, item.id]);

  useEffect(() => {
    if (!isOpen) return;
    return lockScroll();
  }, [isOpen]);

  const close = () => {
    setMode(null);
    if (pushedState.current && window.history.state?.modalOpen === item.id) window.history.back();
    pushedState.current = false;
  };

  const setCurrent = (value) => {
    const next = Math.max(0, value);
    const capped = item.total ? Math.min(next, item.total) : next;
    if (capped === item.current) return;
    // Reading past the "out so far" count means more has come out
    const released = info.released && capped > info.released ? capped : item.released;
    onUpdate({ ...item, current: capped, ...(info.released ? { released } : {}) });
  };

  const step = (delta) => setCurrent(item.current + delta);

  // Everything in the count but its element, which can be typed in for pages
  const count = (
    <>
      <strong>{item.current}</strong>
      {info.denom && <span className="progress-total"> / {info.denom}{info.released ? '+' : ''}</span>}
      {unitShort && <span className="progress-unit"> {unitShort}</span>}
    </>
  );

  const openCard = () => setMode('view');
  const updateMovie = (next) => next && onUpdate(next);

  return (
    <>
      <article
        ref={cardRef}
        className={`lib-card status-${status}`}
        onClick={openCard}
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            openCard();
          }
        }}
        tabIndex={0}
        aria-label={
          movie
            ? `${item.title}, ${statusLabel(status, item.type)}${timesWatched(item) > 1 ? `, ${timesWatched(item)} times` : ''}`
            : `${item.title}, ${statusLabel(status, item.type)}, ${item.current}${info.denom ? ` of ${info.denom}${info.released ? ' so far' : ''}` : ''} ${unitLong}`
        }
      >
        <Cover item={item} className="lib-card-cover" lazy />

        <div className="lib-card-body">
          <div className="lib-card-meta">
            <span className="status-label"><span className="status-dot" />{statusLabel(status, item.type)}</span>
            <span className="meta-sep" aria-hidden="true">·</span>
            <span>{typeLabel}</span>
            {item.rating > 0 && (
              <span className="lib-card-rating" aria-label={`Rated ${item.rating} of 5`}>
                <Star size={11} />{item.rating}
              </span>
            )}
          </div>

          <h3 className="lib-card-title" title={item.title}>{item.title}</h3>

          {/* Whatever doesn't fit is clipped here, so cards never grow */}
          <div className="lib-card-extra">
            {item.alias && <p className="lib-card-alias" title={item.alias}>{item.alias}</p>}
            {item.author && <p className="lib-card-alias" title={item.author}>{item.author}</p>}
            {item.tags?.length > 0 && (
              <ul className="lib-card-tags" aria-label="Tags">
                {item.tags.slice(0, 3).map((t) => <li key={t}>{t}</li>)}
                {item.tags.length > 3 && <li className="more">+{item.tags.length - 3}</li>}
              </ul>
            )}
          </div>

          {movie ? (
            <div className="lib-card-progress">
              <div className="lib-card-progress-text">
                <MovieLine item={item} />
              </div>
              <MovieButton item={item} onUpdate={updateMovie} />
            </div>
          ) : (
          <div className="lib-card-progress">
            <div className="lib-card-progress-text">
              <div className="progress-line">
                {item.type === 'book' && bookUnitOf(item) === 'pages' ? (
                  <PageCount current={item.current} onSet={setCurrent}>{count}</PageCount>
                ) : (
                  <span className="progress-count">{count}</span>
                )}
                <ProgressTag info={info} />
              </div>
              <div className={`progress-track ${info.denom ? '' : 'is-open'}`} aria-hidden="true">
                {info.denom && <span style={{ width: `${isVisible ? progress : 0}%` }} />}
              </div>
            </div>
            <Stepper item={item} onStep={step} />
          </div>
          )}
        </div>
      </article>

      {isOpen && createPortal(
        <div className="modal-overlay detail-overlay" onClick={close}>
          <div
            className={`entry-detail fade-in status-${status}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`detail-title-${item.id}`}
            onClick={(e) => e.stopPropagation()}
          >
            {mode === 'edit' ? (
              <EditPanel
                item={item}
                tagSuggestions={tagSuggestions}
                onCancel={() => setMode('view')}
                onSave={(changes) => {
                  onUpdate({ ...item, ...changes });
                  setMode('view');
                }}
              />
            ) : (
              <DetailPanel
                item={item}
                status={status}
                typeLabel={typeLabel}
                unitLong={unitLong}
                progress={progress}
                info={info}
                onUpdate={onUpdate}
                onStep={step}
                onMovie={updateMovie}
                onClose={close}
                onEdit={() => setMode('edit')}
                onDelete={() => {
                  close();
                  onDelete(item.id); // undoable from the toast, so no confirm dialog
                }}
              />
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

function DetailPanel({ item, status, typeLabel, unitLong, progress, info, onUpdate, onStep, onMovie, onClose, onEdit, onDelete }) {
  const movie = isMovie(item);
  const times = timesWatched(item);
  const [notes, setNotes] = useState(item.notes || '');
  const [savedNotes, setSavedNotes] = useState(item.notes || '');
  // Follow changes made elsewhere (another device, undo)
  if ((item.notes || '') !== savedNotes) {
    setSavedNotes(item.notes || '');
    setNotes(item.notes || '');
  }
  const [notesState, setNotesState] = useState(null); // null | 'saved'
  const [editingCount, setEditingCount] = useState(false);
  const [countDraft, setCountDraft] = useState(String(item.current));
  const activity = useItemHistory(item.id, true);
  // Newest first; viewings from before they were logged only have completedAt
  const lastWatched = activity.find((r) => r.viewing)?.at || item.completedAt;
  const coverRgb = useCoverColor(useCoverSrc(item), item.coverRef || item.coverUrl);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !e.defaultPrevented && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const saveNotes = () => {
    if (notes === (item.notes || '')) return;
    onUpdate({ ...item, notes });
    setNotesState('saved');
    setTimeout(() => setNotesState(null), 1800);
  };

  const commitCount = () => {
    let n = parseInt(countDraft, 10);
    if (!Number.isFinite(n) || n < 0) n = 0;
    if (item.total && n > item.total) n = item.total;
    if (n !== item.current) onUpdate({ ...item, current: n });
    setEditingCount(false);
  };

  const remaining = info.total ? Math.max(0, info.total - item.current) : null;
  const lengthText = movie
    ? formatRuntime(item.runtime) || 'Not set'
    : info.total
      ? `${info.total} ${unitLong}`
      : info.ongoing
        ? info.released ? `${info.released}+ so far` : 'Still releasing'
        : 'Not set';
  const details = [
    ['Type', typeLabel],
    ['Author', item.type === 'book' ? item.author : null],
    [movie ? 'Running time' : 'Length', lengthText],
    ['Added', formatDate(item.createdAt)],
    ['Started', formatDate(item.startedAt)],
    [movie ? (times > 1 ? 'First watched' : 'Watched') : 'Finished', formatDate(item.completedAt)],
    ['Last watched', movie && times > 1 ? formatDate(lastWatched) : null],
    ['Last updated', item.updatedAt ? formatRelativeTime(item.updatedAt) : null],
  ].filter(([, v]) => v);

  // Header tint taken from the cover; neutral when there is no cover
  const heroStyle = coverRgb ? { '--cover-rgb': coverRgb.join(', ') } : undefined;

  return (
    <>
      {/* Tint sits behind the scroller, so the scrollbar lies on it too */}
      <div className={`media-backdrop ${coverRgb ? 'has-tint' : ''}`} style={heroStyle} aria-hidden="true" />
      <button type="button" className="detail-close" onClick={onClose} aria-label="Close">
        <CloseIcon size={18} />
      </button>

      <div className="media-scroll">
        <header className="media-hero">
          <div className="media-hero-inner">
            <Cover item={item} className="media-cover" />
            <div className="media-heading">
              <div className="media-chips">
                <span className="media-chip">{typeLabel}</span>
                <span className={`media-chip status-${status}`}>
                  <span className="status-dot" />
                  {statusLabel(status, item.type)}
                </span>
                {info.ongoing && <span className="media-chip">Releasing</span>}
              </div>
              <h2 className="detail-title media-title" id={`detail-title-${item.id}`}>{item.title}</h2>
              {item.alias && <p className="media-alias">{item.alias}</p>}
              {item.type === 'book' && item.author && <p className="media-alias">by {item.author}</p>}
              <dl className="media-quick">
                <div>
                  <dt>{movie ? 'Watched' : 'Progress'}</dt>
                  <dd>
                    {movie
                      ? times ? <>{times}<span> {times === 1 ? 'time' : 'times'}</span></> : '—'
                      : <>{item.current}{info.denom && <span> / {info.denom}{info.released ? '+' : ''}</span>}</>}
                  </dd>
                </div>
                <div>
                  <dt>Rating</dt>
                  <dd>{item.rating ? <>{item.rating}<span> / 5</span></> : '—'}</dd>
                </div>
                {item.createdAt && (
                  <div>
                    <dt>Added</dt>
                    <dd>{formatDate(item.createdAt)}</dd>
                  </div>
                )}
              </dl>
              {/* Actions live with the title, so there's no detached footer */}
              <div className="media-actions">
                <button type="button" className="detail-btn primary" onClick={onEdit}>
                  <Pencil size={15} strokeWidth={2} aria-hidden="true" />
                  Edit details
                </button>
                {item.anilistUrl && (
                  <button type="button" className="detail-btn" onClick={() => openExternal(item.anilistUrl)}>
                    <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
                    AniList
                  </button>
                )}
                {item.openLibraryUrl && (
                  <button type="button" className="detail-btn" onClick={() => openExternal(item.openLibraryUrl)}>
                    <ExternalLink size={15} strokeWidth={2} aria-hidden="true" />
                    Open Library
                  </button>
                )}
                <button
                  type="button"
                  className="detail-btn icon danger"
                  onClick={onDelete}
                  aria-label="Remove from library"
                  title="Remove from library"
                >
                  <Trash2 size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </header>

        <div className="media-body">
          <div className="media-main">
            {movie ? (
            <section className="detail-progress" aria-label="Watched">
              <div className="detail-progress-top">
                <div className="detail-count">
                  <span className="detail-count-value static">{times}</span>
                  <span className="detail-count-total">{times === 1 ? 'time watched' : 'times watched'}</span>
                </div>
                <MovieButton item={item} onUpdate={onMovie} large />
              </div>
              <p className="detail-progress-note">
                {times
                  ? `${times > 1 ? 'Last watched' : 'Watched'} ${formatDate(lastWatched) || ''}${item.runtime ? ` · ${formatRuntime(item.runtime * times)} in all` : ''}`.replace(/ +·/, ' ·')
                  : 'Not watched yet. Tap ✓ once you have.'}
              </p>
            </section>
            ) : (
            <section className="detail-progress" aria-label="Progress">
              <div className="detail-progress-top">
                <div className="detail-count">
                  {editingCount ? (
                    <input
                      className="detail-count-input"
                      inputMode="numeric"
                      autoFocus
                      value={countDraft}
                      onChange={(e) => setCountDraft(e.target.value.replace(/[^0-9]/g, ''))}
                      onBlur={commitCount}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitCount();
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingCount(false);
                        }
                      }}
                      aria-label="Progress"
                    />
                  ) : (
                    <button
                      type="button"
                      className="detail-count-value"
                      onClick={() => {
                        setCountDraft(String(item.current));
                        setEditingCount(true);
                      }}
                      title="Type a number"
                    >
                      {item.current}
                    </button>
                  )}
                  <span className="detail-count-total">
                    {info.denom ? `/ ${info.denom}${info.released ? '+' : ''} ${unitLong}` : `${unitLong} so far`}
                  </span>
                </div>
                <Stepper item={item} onStep={onStep} large />
              </div>
              <div className={`progress-track progress-track-large ${info.denom ? '' : 'is-open'}`} aria-hidden="true">
                {info.denom && <span style={{ width: `${progress}%` }} />}
              </div>
              <p className="detail-progress-note">
                {info.total ? (
                  remaining === 0 ? 'All done' : `${Math.round(progress)}% · ${remaining} ${unitLong} to go`
                ) : info.released ? (
                  info.caughtUp
                    ? 'Caught up with the latest release'
                    : `${info.behind} ${unitLong} behind the latest release`
                ) : (
                  <>
                    {info.ongoing ? 'Still releasing.' : 'Length not set.'}{' '}
                    <button type="button" className="inline-link" onClick={onEdit}>
                      {info.ongoing ? `Add how many ${unitLong} are out` : 'Set the total'}
                    </button>
                  </>
                )}
              </p>
            </section>
            )}

            <section className="detail-section">
              <h3 className="detail-label">Status</h3>
              <div className="detail-status" role="radiogroup" aria-label="Status">
                {STATUS_ORDER.filter((key) => statusesFor(item.type).includes(key) || key === status).map((key) => (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={status === key}
                    className={`detail-status-btn status-${key} ${status === key ? 'active' : ''}`}
                    onClick={() => onUpdate({ ...item, status: key, ...(movie && key !== 'completed' ? { rewatches: 0 } : {}) })}
                  >
                    <span className="status-dot" />
                    {statusLabel(key, item.type)}
                  </button>
                ))}
              </div>
            </section>

            <section className="detail-section">
              <h3 className="detail-label">Your rating</h3>
              <div className="detail-rating" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={item.rating === n}
                    aria-label={`${n} star${n > 1 ? 's' : ''}`}
                    className={n <= item.rating ? 'on' : ''}
                    onClick={() => onUpdate({ ...item, rating: item.rating === n ? 0 : n })}
                  >
                    <Star size={22} filled={n <= item.rating} />
                  </button>
                ))}
                <span className="detail-rating-text">{item.rating ? `${item.rating} / 5` : 'Not rated'}</span>
              </div>
            </section>

            <section className="detail-section">
              <h3 className="detail-label">
                Notes
                {notesState === 'saved' && <span className="detail-saved">Saved</span>}
              </h3>
              <textarea
                className="elegant-textarea"
                placeholder="Thoughts, where you left off, favourite moments…"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={saveNotes}
                rows={4}
              />
            </section>
          </div>

          <aside className="media-side">
            <section className="media-panel">
              <h3 className="detail-label">Details</h3>
              <dl className="media-details">
                {details.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
              {item.tags?.length > 0 && (
                <ul className="lib-card-tags media-tags" aria-label="Tags">
                  {item.tags.map((t) => <li key={t}>{t}</li>)}
                </ul>
              )}
            </section>

            <section className="media-panel">
              <h3 className="detail-label">Recent activity</h3>
              {activity.length > 0 ? (
                <ul className="detail-activity">
                  {activity.slice(0, 6).map((r) => (
                    <li key={r.id}>
                      {r.viewing ? (
                        <span className="detail-activity-range">{r.from > 0 ? 'Watched again' : 'Watched'}</span>
                      ) : (
                        <>
                          <span className="detail-activity-change">
                            {r.to > r.from ? '+' : '−'}{Math.abs(r.to - r.from)}
                          </span>
                          <span className="detail-activity-range">{r.from} → {r.to}</span>
                        </>
                      )}
                      <span className="detail-activity-time">{r.viewing ? formatDate(r.at) : formatRelativeTime(r.at)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="media-empty">{movie ? 'Each time you watch it shows up here.' : 'Progress you log shows up here.'}</p>
              )}
            </section>
          </aside>
        </div>
      </div>

    </>
  );
}

function EditPanel({ item, tagSuggestions, onCancel, onSave }) {
  const [title, setTitle] = useState(item.title);
  const [alias, setAlias] = useState(item.alias || '');
  const [type, setType] = useState(item.type);
  const [total, setTotal] = useState(item.total ? String(item.total) : '');
  const [ongoing, setOngoing] = useState(!item.total && !!item.ongoing);
  const [released, setReleased] = useState(item.released ? String(item.released) : '');
  const [bookUnit, setBookUnit] = useState(bookUnitOf(item));
  const [author, setAuthor] = useState(item.author || '');
  const [runtime, setRuntime] = useState(item.runtime ? String(item.runtime) : '');
  // A web or newly chosen cover (coverUrl) or the stored custom one (coverRef)
  const [cover, setCover] = useState({ coverUrl: item.coverUrl || '', coverRef: item.coverRef || null });
  const coverSrc = useCoverSrc(cover);
  const [tags, setTags] = useState(item.tags || []);
  const [coverError, setCoverError] = useState(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !e.defaultPrevented && onCancel();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const save = () => {
    if (!title.trim()) return;
    const movie = type === 'movie';
    const length = movie ? { total: null, ongoing: false, released: null } : parseLength({ ongoing, total, released });
    onSave({
      title: title.trim(),
      alias: alias.trim(),
      type,
      ...length,
      ...(type === 'book' ? { bookUnit, author: author.trim() } : {}),
      ...(movie ? { runtime: parseRuntime(runtime), rewatches: item.rewatches || 0 } : {}),
      // A movie can't be "in progress"
      ...(movie && !statusesFor('movie').includes(item.status) ? { status: 'planned' } : {}),
      current: length.total ? Math.min(item.current || 0, length.total) : item.current,
      coverUrl: cover.coverUrl.trim(),
      coverRef: cover.coverRef || undefined,
      tags: normalizeTags(tags),
    });
  };

  const upload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setCover({ coverUrl: await readCoverImage(file), coverRef: null });
      setCoverError(null);
    } catch (err) {
      console.error(err);
      setCoverError(err?.message || 'That image could not be used.');
    }
  };

  return (
    <>
      <header className="edit-header">
        <h2 className="detail-title" id={`detail-title-${item.id}`}>Edit details</h2>
        <button type="button" className="detail-close static" onClick={onCancel} aria-label="Back to details">
          <CloseIcon size={18} />
        </button>
      </header>

      <form className="detail-body edit-body" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="edit-cover-row">
          <label htmlFor={`edit-cover-${item.id}`} className="edit-cover" title="Change cover">
            {coverSrc ? <img src={coverSrc} alt="" /> : hasCover(cover) ? null : <span className="cover-fallback heading-serif">{(title || '?').charAt(0).toUpperCase()}</span>}
            <span className="edit-cover-hint">Change</span>
          </label>
          <input id={`edit-cover-${item.id}`} type="file" accept="image/*" onChange={upload} className="hidden-file-input" />
          <div className="edit-cover-fields">
            <div className="form-group">
              <label className="elegant-label" htmlFor={`edit-title-${item.id}`}>Title</label>
              <input id={`edit-title-${item.id}`} className="elegant-input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
            </div>
            <div className="form-group">
              <label className="elegant-label" htmlFor={`edit-alias-${item.id}`}>Alias</label>
              <input id={`edit-alias-${item.id}`} className="elegant-input" value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Alternative name" />
            </div>
          </div>
        </div>
        {coverError && <p className="edit-error">{coverError}</p>}
        {hasCover(cover) && (
          <button type="button" className="edit-link" onClick={() => setCover({ coverUrl: '', coverRef: null })}>Remove cover</button>
        )}

        <TypePicker type={type} onChange={setType} />

        {type === 'book' && (
          <BookFields unit={bookUnit} onUnitChange={setBookUnit} author={author} onAuthorChange={setAuthor} />
        )}

        {type === 'movie' ? (
          <RuntimeField value={runtime} onChange={setRuntime} />
        ) : (
          <TotalField
            unitLong={unitsFor({ type, bookUnit }).long}
            ongoing={ongoing}
            onOngoingChange={setOngoing}
            total={total}
            onTotalChange={setTotal}
            released={released}
            onReleasedChange={setReleased}
          />
        )}

        <div className="form-group">
          <span className="elegant-label">Tags</span>
          <TagInput value={tags} onChange={setTags} suggestions={tagSuggestions} />
        </div>

        {/* lets Enter in a field submit */}
        <button type="submit" hidden />
      </form>

      <footer className="detail-footer">
        <div className="detail-footer-spacer" />
        <button type="button" className="detail-btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="detail-btn primary" onClick={save} disabled={!title.trim()}>Save changes</button>
      </footer>
    </>
  );
}

// Cards only re-render when their own entry (or a handler) changes.
export default memo(TrackerItem);
