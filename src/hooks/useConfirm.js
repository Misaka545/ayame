import { useCallback, useState } from 'react';

const CLOSED = {
  isOpen: false,
  title: '',
  message: '',
  onConfirm: null,
  onCancel: null,
  confirmText: 'OK',
  cancelText: 'Cancel',
};

// State + helpers for the shared <ConfirmModal> (confirm dialogs and alerts).
export function useConfirm() {
  const [config, setConfig] = useState(CLOSED);

  const close = useCallback(() => setConfig((prev) => ({ ...prev, isOpen: false })), []);

  const confirm = useCallback((message, onConfirm, title = 'Confirm', confirmText = 'OK') => {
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
    });
  }, [close]);

  const alert = useCallback((message, title = 'Notice') => {
    setConfig({
      isOpen: true,
      title,
      message,
      onConfirm: close,
      onCancel: null,
      confirmText: 'OK',
      cancelText: null,
    });
  }, [close]);

  return { config, confirm, alert };
}
