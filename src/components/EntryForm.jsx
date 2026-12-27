import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import TitleSearchInput from './TitleSearchInput';
import TagInput from './TagInput';
import { normalizeTags } from '../lib/tags';
import { parseLength } from '../lib/items';
import { ImagePlus } from 'lucide-react';
import { CloseIcon } from './icons';
import TotalField from './TotalField';
import { BookFields, RuntimeField, TypePicker } from './TypeFields';
import { DEFAULT_BOOK_UNIT, normalizeType, parseRuntime, statusLabel, statusesFor, unitsFor } from '../lib/mediaTypes';
import { readCoverImage } from '../utils/coverImage';
import { lockScroll } from '../lib/smoothScroll';
import './EntryForm.css';
import './TrackerItem.css'; // shares the media view's dialog styles
export default function EntryForm({ onAdd, prefillData, isOpen, onClose, tagSuggestions = [], alert = window.alert }) {
  const [title, setTitle] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [type, setType] = useState('anime');
  const [total, setTotal] = useState('');
  const [ongoing, setOngoing] = useState(false);
  const [released, setReleased] = useState('');
  const [status, setStatus] = useState('watching');
  const [alias, setAlias] = useState('');
  // Where the entry was picked from: { site, url, fields } (fields are saved)
  const [link, setLink] = useState(null);
  const [searchIn, setSearchIn] = useState('anilist'); // or 'books'
  const [tags, setTags] = useState([]);
  const [bookUnit, setBookUnit] = useState(DEFAULT_BOOK_UNIT);
  const [author, setAuthor] = useState('');
  const [runtime, setRuntime] = useState('');

  // Reset the form each time the modal opens (adjusting state during render
  // instead of in an effect avoids an extra render pass).
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setTitle(prefillData?.title || '');
      setCoverUrl(prefillData?.imageSrc || '');
      setType(normalizeType(prefillData?.meta));
      setTotal('');
      setOngoing(false);
      setReleased('');
      setStatus('watching');
      setAlias('');
      setLink(null);
      setSearchIn(normalizeType(prefillData?.meta) === 'book' ? 'books' : 'anilist');
      setTags([]);
      setBookUnit(DEFAULT_BOOK_UNIT);
      setAuthor('');
      setRuntime('');
    }
  }

  // A movie is planned or watched, never "in progress"
  const changeType = (next) => {
    setType(next);
    if (!statusesFor(next).includes(status)) setStatus('planned');
  };

  const pickType = (next) => {
    changeType(next);
    setSearchIn(next === 'book' ? 'books' : 'anilist');
  };

  const handleSearchSelect = (fields) => {
    setTitle(fields.title);
    setAlias(fields.alias);
    changeType(fields.type);
    if (fields.bookUnit) setBookUnit(fields.bookUnit);
    setRuntime(fields.runtime ? String(fields.runtime) : '');
    setTotal(fields.total ? String(fields.total) : '');
    setOngoing(!!fields.ongoing);
    setReleased(fields.released ? String(fields.released) : '');
    setCoverUrl(fields.coverUrl);
    // AniList doesn't give an author; don't leave the last picked book's
    if (fields.author !== undefined || link) setAuthor(fields.author || '');
    setLink(
      fields.openLibraryUrl
        ? { site: 'Open Library', url: fields.openLibraryUrl, fields: { openLibraryUrl: fields.openLibraryUrl } }
        : { site: 'AniList', url: fields.anilistUrl, fields: { anilistId: fields.anilistId, anilistUrl: fields.anilistUrl } }
    );
    // Keep tags the user already typed, add the AniList genres
    setTags((current) => normalizeTags([...current, ...fields.tags]));
  };

  const hasPushedState = useRef(false);

  // Freeze page scrolling behind the modal
  useEffect(() => {
    if (!isOpen) return;
    return lockScroll();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      if (!hasPushedState.current) {
        window.history.pushState({ modalOpen: 'entryForm' }, '');
        hasPushedState.current = true;
      }
      const handlePopState = () => {
        if (onClose) onClose();
        hasPushedState.current = false;
      };
      window.addEventListener('popstate', handlePopState);
      return () => window.removeEventListener('popstate', handlePopState);
    } else {
      hasPushedState.current = false;
    }
  }, [isOpen, onClose]);

  const closeModal = () => {
    if (onClose) onClose();
    if (hasPushedState.current && window.history.state?.modalOpen === 'entryForm') {
      window.history.back();
    }
    hasPushedState.current = false;
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const base64Url = await readCoverImage(file);
      setCoverUrl(base64Url);
      e.target.value = '';
    } catch (err) {
      console.error(err);
      alert(err?.message || 'Try a different image.', 'Can’t use this image', { tone: 'error' });
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;

    const movie = type === 'movie';
    const length = movie ? { total: null, ongoing: false, released: null } : parseLength({ ongoing, total, released });
    const safeTotal = length.total;
    const typeFields =
      type === 'book' ? { bookUnit, ...(author.trim() ? { author: author.trim() } : {}) }
      : movie ? { rewatches: 0, ...(parseRuntime(runtime) ? { runtime: parseRuntime(runtime) } : {}) }
      : {};

    onAdd({
      id: Date.now(),
      title: title.trim(),
      coverUrl: coverUrl.trim(),
      type,
      // Entries added as already completed start at full progress
      current: status === 'completed' && safeTotal ? safeTotal : 0,
      ...length,
      ...typeFields,
      status,
      alias: alias.trim(),
      rating: 0,
      notes: '',
      tags: normalizeTags(tags),
      createdAt: new Date().toISOString(),
      ...(link?.fields || {}),
    });

    setAlias('');
    closeModal();
  };

  const unitLong = unitsFor({ type, bookUnit }).long;

  return (
    <>
      {isOpen && createPortal(
        <div className="modal-overlay detail-overlay" onClick={closeModal}>
          <div
            className="entry-detail entry-new fade-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-entry-heading"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !e.defaultPrevented) closeModal();
            }}
          >
            <header className="edit-header">
              <div>
                <h2 className="detail-title" id="new-entry-heading">New entry</h2>
                <p className="edit-subtitle">Type a title to search for it, or fill it in yourself.</p>
              </div>
              <button type="button" className="detail-close static" onClick={closeModal} aria-label="Close">
                <CloseIcon size={18} />
              </button>
            </header>

            <form id="new-entry-form" className="detail-body edit-body" onSubmit={handleSubmit}>
              <div className="edit-cover-row">
                <label htmlFor="new-entry-cover" className={`edit-cover ${coverUrl ? '' : 'is-empty'}`} title="Choose a cover">
                  {coverUrl ? (
                    <img src={coverUrl} alt="" />
                  ) : (
                    <span className="edit-cover-empty">
                      <ImagePlus size={22} strokeWidth={1.6} aria-hidden="true" />
                      Add cover
                    </span>
                  )}
                  {coverUrl && <span className="edit-cover-hint">Change</span>}
                </label>
                <input id="new-entry-cover" type="file" accept="image/*" onChange={handleImageUpload} className="hidden-file-input" />

                <div className="edit-cover-fields">
                  <div className="form-group">
                    <label className="elegant-label" htmlFor="entry-title">Title</label>
                    <TitleSearchInput
                      source={searchIn}
                      onSourceChange={setSearchIn}
                      inputId="entry-title"
                      value={title}
                      onChange={setTitle}
                      onSelect={handleSearchSelect}
                      autoFocus
                    />
                    {link && (
                      <span className="anilist-linked">
                        <a href={link.url} target="_blank" rel="noopener noreferrer">Linked to {link.site} ↗</a>
                        <button
                          type="button"
                          className="anilist-unlink"
                          onClick={() => setLink(null)}
                          title={`Unlink from ${link.site}`}
                          aria-label={`Unlink from ${link.site}`}
                        >
                          ✕
                        </button>
                      </span>
                    )}
                  </div>
                  <div className="form-group">
                    <label className="elegant-label" htmlFor="entry-alias">Alias</label>
                    <input
                      id="entry-alias"
                      className="elegant-input"
                      type="text"
                      placeholder="Alternative name"
                      value={alias}
                      onChange={(e) => setAlias(e.target.value)}
                      autoComplete="off"
                      enterKeyHint="done"
                    />
                  </div>
                </div>
              </div>
              {coverUrl && (
                <button type="button" className="edit-link" onClick={() => setCoverUrl('')}>Remove cover</button>
              )}

              <TypePicker type={type} onChange={pickType} />

              <div className="form-group">
                <span className="elegant-label">Status</span>
                <div className="detail-status" role="radiogroup" aria-label="Status">
                  {statusesFor(type).filter((v) => v !== 'dropped').map((value) => ({ value, label: statusLabel(value, type) })).map((st) => (
                    <button
                      key={st.value}
                      type="button"
                      role="radio"
                      aria-checked={status === st.value}
                      className={`detail-status-btn status-${st.value} ${status === st.value ? 'active' : ''}`}
                      onClick={() => setStatus(st.value)}
                    >
                      <span className="status-dot" />
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {type === 'book' && (
                <BookFields unit={bookUnit} onUnitChange={setBookUnit} author={author} onAuthorChange={setAuthor} />
              )}

              {type === 'movie' ? (
                <RuntimeField value={runtime} onChange={setRuntime} />
              ) : (
                <TotalField
                  unitLong={unitLong}
                  ongoing={ongoing}
                  onOngoingChange={setOngoing}
                  total={total}
                  onTotalChange={setTotal}
                  released={released}
                  onReleasedChange={setReleased}
                />
              )}
              {type === 'book' && link?.fields.openLibraryUrl && total && (
                <p className="edit-subtitle">The page count is typical for this book. Change it if your copy differs.</p>
              )}

              <div className="form-group">
                <span className="elegant-label">Tags</span>
                <TagInput value={tags} onChange={setTags} suggestions={tagSuggestions} placeholder="e.g. Isekai, Rewatch…" />
              </div>
            </form>

            <footer className="detail-footer">
              <div className="detail-footer-spacer" />
              <button type="button" className="detail-btn" onClick={closeModal}>Cancel</button>
              <button type="submit" form="new-entry-form" className="detail-btn primary" disabled={!title.trim()}>
                Add entry
              </button>
            </footer>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
