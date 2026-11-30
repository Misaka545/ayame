import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import AniListTitleInput from './AniListTitleInput';
import TagInput from './TagInput';
import { normalizeTags } from '../lib/tags';
import { parseLength } from '../lib/items';
import { ImagePlus } from 'lucide-react';
import { CloseIcon } from './icons';
import TotalField from './TotalField';
import { compressAndEncodeImage } from '../utils/imageCompressor';
import { lockScroll } from '../lib/smoothScroll';
import './EntryForm.css';
import './TrackerItem.css'; // shares the media view's dialog styles
export default function EntryForm({ onAdd, prefillData, isOpen, onClose, tagSuggestions = [] }) {
  const [title, setTitle] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [type, setType] = useState('anime');
  const [total, setTotal] = useState('');
  const [ongoing, setOngoing] = useState(false);
  const [released, setReleased] = useState('');
  const [status, setStatus] = useState('watching');
  const [alias, setAlias] = useState('');
  const [anilist, setAnilist] = useState(null); // { id, url } when picked from AniList
  const [tags, setTags] = useState([]);

  // Reset the form each time the modal opens (adjusting state during render
  // instead of in an effect avoids an extra render pass).
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen);
    if (isOpen) {
      setTitle(prefillData?.title || '');
      setCoverUrl(prefillData?.imageSrc || '');
      setType(prefillData?.meta || 'anime');
      setTotal('');
      setOngoing(false);
      setReleased('');
      setStatus('watching');
      setAlias('');
      setAnilist(null);
      setTags([]);
    }
  }

  const handleAniListSelect = (fields) => {
    setTitle(fields.title);
    setAlias(fields.alias);
    setType(fields.type);
    setTotal(fields.total ? String(fields.total) : '');
    setOngoing(!!fields.ongoing);
    setReleased(fields.released ? String(fields.released) : '');
    setCoverUrl(fields.coverUrl);
    setAnilist({ id: fields.anilistId, url: fields.anilistUrl });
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
      const base64Url = await compressAndEncodeImage(file);
      setCoverUrl(base64Url);
      e.target.value = '';
    } catch (err) {
      console.error(err);
      alert(err?.message === 'Image is too large even after compression' ? 'This image is too large. Please choose a smaller one.' : 'Failed to process image');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!title.trim()) return;

    const length = parseLength({ ongoing, total, released });
    const safeTotal = length.total;

    onAdd({
      id: Date.now(),
      title: title.trim(),
      coverUrl: coverUrl.trim(),
      type,
      // Entries added as already completed start at full progress
      current: status === 'completed' && safeTotal ? safeTotal : 0,
      ...length,
      status,
      alias: alias.trim(),
      rating: 0,
      notes: '',
      tags: normalizeTags(tags),
      createdAt: new Date().toISOString(),
      ...(anilist ? { anilistId: anilist.id, anilistUrl: anilist.url } : {}),
    });

    setAlias('');
    closeModal();
  };

  const isRead = ['manga', 'magazine', 'book'].includes(type);
  const unitLong = { anime: 'episodes', manga: 'chapters', magazine: 'issues', book: 'volumes', movie: 'parts' }[type] || 'episodes';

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
                <p className="edit-subtitle">Type a title to search AniList, or fill it in yourself.</p>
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
                    <AniListTitleInput
                      inputId="entry-title"
                      value={title}
                      onChange={setTitle}
                      onSelect={handleAniListSelect}
                      autoFocus
                    />
                    {anilist && (
                      <span className="anilist-linked">
                        <a href={anilist.url} target="_blank" rel="noopener noreferrer">Linked to AniList ↗</a>
                        <button
                          type="button"
                          className="anilist-unlink"
                          onClick={() => setAnilist(null)}
                          title="Unlink from AniList"
                          aria-label="Unlink from AniList"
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

              <div className="form-group">
                <span className="elegant-label">Type</span>
                <div className="status-pills" role="radiogroup" aria-label="Type">
                  {['anime', 'manga', 'movie', 'magazine', 'book'].map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="radio"
                      aria-checked={type === t}
                      className={`status-pill-btn ${type === t ? 'active' : ''}`}
                      onClick={() => setType(t)}
                      style={{ textTransform: 'capitalize' }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <span className="elegant-label">Status</span>
                <div className="detail-status" role="radiogroup" aria-label="Status">
                  {[
                    { value: 'watching', label: isRead ? 'Reading' : 'Watching' },
                    { value: 'planned', label: isRead ? 'Plan to read' : 'Plan to watch' },
                    { value: 'completed', label: 'Completed' },
                    { value: 'on-hold', label: 'On hold' },
                  ].map((st) => (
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

              <TotalField
                unitLong={unitLong}
                ongoing={ongoing}
                onOngoingChange={setOngoing}
                total={total}
                onTotalChange={setTotal}
                released={released}
                onReleasedChange={setReleased}
              />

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
