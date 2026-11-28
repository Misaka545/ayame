import { useEffect, useRef, useState } from 'react';

const MOBILE_QUERY = '(max-width: 768px)';

// True on phone-sized screens; follows window resizes.
export function useIsMobile() {
  const [isMobile, setIsMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches);

  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const onChange = (e) => setIsMobile(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return isMobile;
}

/**
 * Touch handlers that open the sidebar on a right-swipe starting at the left
 * screen edge, and close it on a left-swipe.
 */
export function useEdgeSwipe({ isOpen, onOpen, onClose }) {
  const start = useRef(null);
  const end = useRef(null);

  return {
    onTouchStart: (e) => {
      end.current = null;
      start.current = { x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY };
    },
    onTouchMove: (e) => {
      end.current = { x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY };
    },
    onTouchEnd: () => {
      if (!start.current || !end.current) return;
      const dx = start.current.x - end.current.x;
      const dy = start.current.y - end.current.y;
      if (Math.abs(dx) <= Math.abs(dy)) return;
      if (dx < -50 && start.current.x < 50) onOpen();
      else if (dx > 50 && isOpen) onClose();
    },
  };
}
