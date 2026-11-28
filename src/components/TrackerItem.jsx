import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import WindowFrame from './WindowFrame';
import { compressAndEncodeImage } from '../utils/imageCompressor';
import { lockScroll } from '../lib/smoothScroll';
import { useItemHistory } from '../hooks/useHistory';
import { formatRelativeTime } from '../lib/history';
import { normalizeTags } from '../lib/tags';
import TagInput from './TagInput';
import './EntryForm.css'; // shared form chips (status-pills)
import './TrackerItem.css';

const MEDIA_TYPES = [
  { value: 'anime', label: 'Anime' },
  { value: 'manga', label: 'Manga' },
  { value: 'movie', label: 'Movie' },
  { value: 'magazine', label: 'Magazine' },
  { value: 'book', label: 'Book' },
];
const READ_TYPES = ['manga', 'magazine', 'book'];

export default function TrackerItem({ item, onUpdate, onDelete, tagSuggestions = [] }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [notes, setNotes] = useState(item.notes || '');
  // Keep local notes in sync when the item changes elsewhere (e.g. another device)
  const [syncedNotes, setSyncedNotes] = useState(item.notes || '');
  if ((item.notes || '') !== syncedNotes) {
    setSyncedNotes(item.notes || '');
    setNotes(item.notes || '');
  }
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(item.title);
  const [editAlias, setEditAlias] = useState(item.alias || '');
  const [editType, setEditType] = useState(item.type);
  const [editTotal, setEditTotal] = useState(item.total || '');
  const [editCoverUrl, setEditCoverUrl] = useState(item.coverUrl || '');
  const [editTags, setEditTags] = useState(item.tags || []);

  const progress = item.total ? Math.min((item.current / item.total) * 100, 100) : 0;
  const isCompleted = item.total && item.current >= item.total;
  const typeLabel = MEDIA_TYPES.find(t => t.value === item.type)?.label || 'Anime';
  const isReadType = READ_TYPES.includes(item.type);
  const hasPushedState = useRef(false);

  useEffect(() => {
    if (isExpanded || isEditing) {
      if (!hasPushedState.current) {
        window.history.pushState({ modalOpen: item.id }, '');
        hasPushedState.current = true;
      }
      const handlePopState = () => {
        setIsExpanded(false);
        setIsEditing(false);
        hasPushedState.current = false;
      };
      window.addEventListener('popstate', handlePopState);
      return () => {
        window.removeEventListener('popstate', handlePopState);
      };
    } else {
      hasPushedState.current = false;
    }
  }, [isExpanded, isEditing, item.id]);

  const closeModal = () => {
    setIsExpanded(false);
    setIsEditing(false);
    if (hasPushedState.current && window.history.state?.modalOpen === item.id) {
      window.history.back();
    }
    hasPushedState.current = false;
  };

  const [isPop, setIsPop] = useState(false);
  const [editingCurrentId, setEditingCurrentId] = useState(null); 
  const [editCurrentValue, setEditCurrentValue] = useState(item.current || 0);

  const titleRef = useRef(null);
  const modalTitleRef = useRef(null);
  const cardRef = useRef(null);
  // Drives the progress bar "fill-up" the first time the card is on screen
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    if (cardRef.current) observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, []);

  // Freeze page scrolling behind this card's modals
  const isAnyModalOpen = isExpanded || isEditing;
  const activity = useItemHistory(item.id, isExpanded);
  useEffect(() => {
    if (!isAnyModalOpen) return;
    return lockScroll();
  }, [isAnyModalOpen]);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [isModalOverflowing, setIsModalOverflowing] = useState(false);

  useEffect(() => {
    if (titleRef.current) {
      setIsOverflowing(titleRef.current.scrollWidth > titleRef.current.clientWidth);
    }
  }, [item.title]);

  useEffect(() => {
    if (isExpanded && modalTitleRef.current) {
      setIsModalOverflowing(modalTitleRef.current.scrollWidth > modalTitleRef.current.clientWidth);
    }
  }, [item.title, isExpanded]);

  const handleCurrentSubmit = () => {
    let num = parseInt(editCurrentValue, 10);
    if (isNaN(num) || num < 0) num = 0;
    if (item.total && num > item.total) num = item.total;
    
    if (num !== item.current) {
      onUpdate({ ...item, current: num });
    }
    setEditingCurrentId(null);
  };

  const handleIncrement = (e) => {
    e.stopPropagation();
    const newCurrent = item.total ? Math.min(item.current + 1, item.total) : item.current + 1;
    onUpdate({ ...item, current: newCurrent });
    
    setIsPop(false);
    setTimeout(() => setIsPop(true), 10);
  };

  const handleDecrement = (e) => {
    e.stopPropagation();
    if (item.current > 0) {
      onUpdate({ ...item, current: item.current - 1 });
    }
  };

  const handleStatusChange = (status) => {
    onUpdate({ ...item, status });
  };

  const handleRating = (rating) => {
    onUpdate({ ...item, rating: item.rating === rating ? 0 : rating });
  };

  const handleSaveNotes = () => {
    if (notes === (item.notes || '')) return;
    onUpdate({ ...item, notes });
  };

  const handleSaveEdit = () => {
    if (!editTitle.trim()) return;
    const parsedTotal = parseInt(editTotal, 10);
    const total = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;
    onUpdate({
      ...item,
      title: editTitle.trim(),
      alias: editAlias.trim(),
      type: editType,
      total,
      current: total ? Math.min(item.current || 0, total) : item.current,
      coverUrl: editCoverUrl.trim(),
      tags: normalizeTags(editTags),
    });
    setIsEditing(false);
    setIsExpanded(true);
  };

  const handleCancelEdit = () => {
    setEditTitle(item.title);
    setEditAlias(item.alias || '');
    setEditType(item.type);
    setEditTotal(item.total || '');
    setEditCoverUrl(item.coverUrl || '');
    setEditTags(item.tags || []);
    setIsEditing(false);
    setIsExpanded(true);
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const base64Url = await compressAndEncodeImage(file);
      setEditCoverUrl(base64Url);
    } catch (err) {
      console.error(err);
      alert(err?.message === 'Image is too large even after compression' ? 'This image is too large. Please choose a smaller one.' : 'Failed to process image');
    }
  };

  const statusConfig = {
    watching: { label: isReadType ? 'Reading' : 'Watching' },
    planned: { label: isReadType ? 'Plan to Read' : 'Plan to Watch' },
    completed: { label: 'Completed' },
    'on-hold': { label: 'On Hold' },
    dropped: { label: 'Dropped' },
  };

  const currentStatus = statusConfig[item.status] || statusConfig.watching;
  
  const renderEditForm = () => (
      <div className="edit-mode-card fade-in" style={{ padding: '1.5rem' }}>
        <div className="form-group">
          <label className="elegant-label">Title</label>
          <input
            className="elegant-input"
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            autoFocus
          />
        </div>

        <div className="form-group">
          <label className="elegant-label">Alias</label>
          <input
            className="elegant-input"
            value={editAlias}
            onChange={(e) => setEditAlias(e.target.value)}
            placeholder="Alternative name..."
          />
        </div>
        
        <div className="form-group">
          <label className="elegant-label">Cover Image</label>
          <div className="image-upload-container">
            <label htmlFor={`edit-entry-cover-${item.id}`} className={`image-upload-box ${editCoverUrl ? 'has-image' : ''}`}>
              {editCoverUrl ? (
                <img src={editCoverUrl} alt="Preview" className="upload-preview" />
              ) : (
                <div className="upload-placeholder">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
                    <circle cx="8.5" cy="8.5" r="1.5"></circle>
                    <polyline points="21 15 16 10 5 21"></polyline>
                  </svg>
                  <span>Tap to update cover</span>
                </div>
              )}
            </label>
            <input
              id={`edit-entry-cover-${item.id}`}
              type="file"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden-file-input"
            />
          </div>
        </div>

        {/* Same chip style as the New Entry form; full width so 5 types wrap cleanly */}
        <div className="form-group">
          <label className="elegant-label">Type</label>
          <div className="status-pills" role="radiogroup" aria-label="Type">
            {MEDIA_TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                role="radio"
                aria-checked={editType === t.value}
                className={`status-pill-btn ${editType === t.value ? 'active' : ''}`}
                onClick={() => setEditType(t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="form-group">
          <label className="elegant-label" htmlFor={`edit-total-${item.id}`}>Total</label>
          <input
            id={`edit-total-${item.id}`}
            className="elegant-input number-input edit-total-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            placeholder="Unknown"
            value={editTotal}
            onChange={(e) => setEditTotal(e.target.value)}
          />
        </div>

        <div className="form-group">
          <label className="elegant-label">Tags</label>
          <TagInput value={editTags} onChange={setEditTags} suggestions={tagSuggestions} />
        </div>

        <div className="edit-actions" style={{ paddingTop: '1rem', marginTop: '1rem', borderTop: '1px solid var(--border-light)' }}>
          <button className="btn-primary mini-btn" onClick={handleSaveEdit} disabled={!editTitle.trim()}>Save Changes</button>
          <button className="btn-secondary mini-btn" onClick={handleCancelEdit}>Cancel</button>
        </div>
      </div>
  );

  const renderHeader = (isModal = false) => {
    const ref = isModal ? modalTitleRef : titleRef;
    const overflowing = isModal ? isModalOverflowing : isOverflowing;

    return (
      <div className={`item-main ${isModal ? 'is-modal' : ''}`} onClick={() => { if(!isModal) setIsExpanded(true); }}>
        <div className="item-cover-wrapper">
          {item.coverUrl ? (
            <img src={item.coverUrl} alt={item.title} className="item-cover-img" loading="lazy" decoding="async" />
          ) : (
            <div className="item-cover-fallback heading-serif">{item.title.charAt(0).toUpperCase()}</div>
          )}
        </div>

        <div className="item-content">
          <div className="item-meta-top">
            <span className="item-type">{typeLabel}</span>
            <div className="dot-divider"></div>
            <span className="item-status">{currentStatus.label}</span>
          </div>
          
          <h3 className="item-title heading-serif" title={item.title} ref={ref}>
            <span className={overflowing ? "item-title-scroll" : ""}>
              {item.title}
            </span>
          </h3>
          {item.alias && <div className="item-alias">{item.alias}</div>}
          {item.tags?.length > 0 && (
            <div className="tag-pills item-tags">
              {/* Full list in the detail view; first 3 on the card */}
              {(isModal ? item.tags : item.tags.slice(0, 3)).map((t) => (
                <span key={t} className="tag-pill">{t}</span>
              ))}
              {!isModal && item.tags.length > 3 && <span className="tag-pill">+{item.tags.length - 3}</span>}
            </div>
          )}
          
          {item.rating > 0 && (
            <div className="item-rating view-stars">
              {[...Array(item.rating)].map((_, i) => (
                <svg key={i} width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26"></polygon>
                </svg>
              ))}
            </div>
          )}
        </div>

        <div className="item-controls" onClick={(e) => e.stopPropagation()}>
          <div className="counter-display">
            {editingCurrentId === (isModal ? 'modal' : 'main') ? (
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                className="counter-input"
                autoFocus
                value={editCurrentValue}
                onChange={(e) => setEditCurrentValue(e.target.value)}
                onBlur={handleCurrentSubmit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCurrentSubmit();
                  if (e.key === 'Escape') {
                    setEditCurrentValue(item.current);
                    setEditingCurrentId(null);
                  }
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span 
                className={`counter-current ${isPop ? 'count-pop' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditCurrentValue(item.current);
                  setEditingCurrentId(isModal ? 'modal' : 'main');
                }}
                title="Click to edit"
              >
                {item.current}
              </span>
            )}
            <span className="counter-divider">/</span>
            <span className="counter-total">{item.total ? item.total : '—'}</span>
          </div>
          <div className="counter-actions">
            <button className="counter-btn" onClick={handleDecrement} disabled={item.current === 0}>−</button>
            <button className="counter-btn" onClick={handleIncrement} disabled={isCompleted}>+</button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div 
        ref={cardRef}
        className={`elegant-item ${isCompleted ? 'completed' : ''}`}
      >
        {renderHeader(false)}

        <div className="progress-container">
          <div className="progress-bar-bg">
            <div className="progress-bar-fill" style={{ width: `${isVisible ? progress : 0}%` }}></div>
          </div>
        </div>
      </div>

      {/* Expanded State Modal */}
      {(isExpanded || isEditing) && createPortal(
        <div className="modal-overlay" onClick={closeModal}>
          <div className={`modal-content fade-in ${isCompleted && !isEditing ? 'completed' : ''}`} onClick={(e) => e.stopPropagation()} style={{ maxWidth: '450px', width: '100%', padding: 0, background: 'var(--bg-main)', boxShadow: '0 10px 40px rgba(0,0,0,0.4)', border: '1px solid var(--border-focus)', cursor: 'default' }}>
            {isEditing ? renderEditForm() : (
              <>
                {renderHeader(true)}
                  <div className="progress-container">
                    <div className="progress-bar-bg">
                      <div className="progress-bar-fill" style={{ width: `${progress}%` }}></div>
                    </div>
                  </div>
                <div className="item-expanded" style={{ borderTop: '1px solid var(--border-light)', marginTop: 0, paddingTop: '1.5rem' }}>
              <div className="expanded-section" style={{ marginTop: 0 }}>
                <label className="expanded-label">Status</label>
                <div className="expanded-pills">
                  {Object.entries(statusConfig).map(([key, val]) => (
                    <button
                      key={key}
                      className={`sub-pill-btn ${item.status === key ? 'active' : ''}`}
                      onClick={() => handleStatusChange(key)}
                    >
                      {val.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="expanded-section">
                <label className="expanded-label">Rating</label>
                <div className="rating-dots">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      className={`rating-star-btn ${star <= item.rating ? 'active' : ''}`}
                      onClick={() => handleRating(star)}
                    >
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26"></polygon>
                      </svg>
                    </button>
                  ))}
                </div>
              </div>

              <div className="expanded-section">
                <label className="expanded-label">Notes</label>
                <textarea
                  className="elegant-textarea"
                  placeholder="Add your thoughts here..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  onBlur={handleSaveNotes}
                  rows={2}
                />
              </div>

              {activity.length > 0 && (
                <div className="expanded-section">
                  <label className="expanded-label">Activity</label>
                  <ul className="activity-list">
                    {activity.slice(0, 5).map((r) => (
                      <li key={r.id} className="activity-row">
                        <span className="activity-change">
                          {r.to > r.from ? '+' : '−'}{Math.abs(r.to - r.from)}
                          <span className="activity-range"> ({r.from} → {r.to})</span>
                        </span>
                        <span className="activity-time">{formatRelativeTime(r.at)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

                <div className="expanded-footer">
                  {item.anilistUrl && (
                    <a
                      className="anilist-link"
                      href={item.anilistUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      AniList ↗
                    </a>
                  )}
                  <button className="edit-btn" onClick={() => {
                    // Start from the latest saved values, not ones captured at mount
                    setEditTitle(item.title);
                    setEditAlias(item.alias || '');
                    setEditType(item.type);
                    setEditTotal(item.total || '');
                    setEditCoverUrl(item.coverUrl || '');
                    setEditTags(item.tags || []);
                    setIsExpanded(false);
                    setIsEditing(true);
                  }}>Edit Info</button>
                  {/* Deleting is undoable from the toast, so no confirm dialog */}
                  <button className="delete-btn" onClick={() => { closeModal(); onDelete(item.id); }}>Remove from List</button>
                </div>
              </div>
             </>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
