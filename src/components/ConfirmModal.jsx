import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import WindowFrame from './WindowFrame';
import { lockScroll } from '../lib/smoothScroll';
import './EntryForm.css';

export default function ConfirmModal({ isOpen, title, message, onConfirm, onCancel, confirmText = 'OK', cancelText = 'Cancel' }) {
  // Freeze page scrolling behind the dialog
  useEffect(() => {
    if (!isOpen) return;
    return lockScroll();
  }, [isOpen]);

  if (!isOpen) return null;

  return createPortal(
    <div className="modal-overlay" onClick={onCancel || onConfirm}>
      <div className="modal-content fade-in" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '320px' }}>
        <WindowFrame title={title || 'Notice'}>
          <div style={{ padding: '1.25rem', textAlign: 'center' }}>
            <p style={{ color: 'var(--text-primary)', marginBottom: '1.5rem', fontSize: '0.95rem', lineHeight: '1.4' }}>
              {message}
            </p>
            <div className="form-actions" style={{ justifyContent: 'center', gap: '0.75rem', marginTop: '0' }}>
              {onCancel && (
                <button type="button" className="elegant-cancel-btn" onClick={onCancel} style={{ padding: '0.4rem 1rem', fontSize: '0.9rem' }}>
                  {cancelText}
                </button>
              )}
              <button type="button" className="elegant-submit-btn" onClick={onConfirm} style={{ padding: '0.4rem 1rem', fontSize: '0.9rem' }}>
                {confirmText}
              </button>
            </div>
          </div>
        </WindowFrame>
      </div>
    </div>,
    document.body
  );
}
