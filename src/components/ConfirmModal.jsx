import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { lockScroll } from '../lib/smoothScroll';
import './ConfirmModal.css';

// Shared dialog for alerts (one button) and decisions (Cancel + action).
// tone: 'info' | 'success' | 'error' | 'warning' | 'danger'
const ICONS = {
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  success: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  error: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.5h.01" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.2L2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4M12 17h.01" />
    </>
  ),
};
ICONS.danger = ICONS.warning;

export default function ConfirmModal({
  isOpen,
  title,
  message,
  onConfirm,
  onCancel,
  confirmText = 'OK',
  cancelText = 'Cancel',
  tone = 'info',
}) {
  const primaryRef = useRef(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    if (!isOpen) return;
    return lockScroll();
  }, [isOpen]);

  // Focus the main action; Escape dismisses (cancels a decision, closes an alert).
  useEffect(() => {
    if (!isOpen) return;
    primaryRef.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        // Don't also close a form or panel open underneath.
        e.preventDefault();
        e.stopPropagation();
        (onCancel || onConfirm)?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onCancel, onConfirm]);

  if (!isOpen) return null;

  return createPortal(
    <div className="dlg-overlay" onClick={onCancel || onConfirm}>
      <div
        className={`dlg dlg-${tone}`}
        role={onCancel ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? messageId : undefined}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dlg-head">
          <span className="dlg-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {ICONS[tone] || ICONS.info}
            </svg>
          </span>
          <h2 className="dlg-title" id={titleId}>{title || 'Notice'}</h2>
        </div>
        {message && <p className="dlg-message" id={messageId}>{message}</p>}
        <div className="dlg-actions">
          {onCancel && (
            <button type="button" className="dlg-btn dlg-btn-secondary" onClick={onCancel}>
              {cancelText}
            </button>
          )}
          <button ref={primaryRef} type="button" className="dlg-btn dlg-btn-primary" onClick={onConfirm}>
            {confirmText}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
