import { useCallback, useState } from 'react';

const CLOSED = {
  isOpen: false,
  title: '',
  message: '',
  onConfirm: null,
  onCancel: null,
  confirmText: 'OK',
  cancelText: 'Cancel',
  tone: 'info',
};

// State + helpers for the shared <ConfirmModal> (decisions and alerts).
// confirm(message, onConfirm, title, actionLabel, { tone })
// alert(message, title, { tone })   tone: info | success | error | warning | danger
export function useConfirm() {
  const [config, setConfig] = useState(CLOSED);

  const close = useCallback(() => setConfig((prev) => ({ ...prev, isOpen: false })), []);

  const confirm = useCallback((message, onConfirm, title = 'Confirm', confirmText = 'OK', { tone = 'info' } = {}) => {
    setConfig({
      isOpen: true,
      title,
      message,
      onConfirm: () => {
        close();
        onConfirm();
      },
      onCancel: close,
      confirmText,
      cancelText: 'Cancel',
      tone,
    });
  }, [close]);

  const alert = useCallback((message, title = 'Notice', { tone = 'info' } = {}) => {
    setConfig({
      isOpen: true,
      title,
      message,
      onConfirm: close,
      onCancel: null,
      confirmText: 'OK',
      cancelText: null,
      tone,
    });
  }, [close]);

  return { config, confirm, alert };
}
