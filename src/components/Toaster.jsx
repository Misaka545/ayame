import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CloseIcon } from './icons';
import './Toaster.css';

// Renders the toast stack from useToasts() at the bottom of the screen.
export default function Toaster({ toasts, onAction, onDismiss }) {
  return createPortal(
    <div className="toaster" role="region" aria-label="Notifications">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            className="toast"
            role="status"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 500, damping: 36 }}
          >
            <span className="toast-message">{t.message}</span>
            {t.actionLabel && (
              <button className="toast-action" onClick={() => onAction(t.id)}>
                {t.actionLabel}
              </button>
            )}
            <button className="toast-close" onClick={() => onDismiss(t.id)} aria-label="Dismiss">
              <CloseIcon size={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body
  );
}
