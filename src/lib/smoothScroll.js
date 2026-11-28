import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

// Single app-wide Lenis instance plus a small lock counter so modals and the
// (non-scrolling) dashboard can freeze page scroll without fighting each other.

let lenis = null;
let lockCount = 0;
let pausedByView = false;

function applyLockState() {
  const locked = lockCount > 0 || pausedByView;
  document.documentElement.classList.toggle('scroll-locked', locked);
  if (!lenis) return;
  if (locked) lenis.stop();
  else lenis.start();
}

export function initSmoothScroll() {
  if (lenis || typeof window === 'undefined') return lenis;
  // Respect users who asked the OS for less motion: keep native scrolling.
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;

  lenis = new Lenis({
    autoRaf: true,
    lerp: 0.1,
    // Modals, dropdowns and the dashboard have their own scroll areas; let them
    // scroll natively (Lenis would otherwise swallow wheel events while stopped).
    prevent: (node) => !!node.closest?.('.modal-overlay, .sort-dropdown-menu, .anilist-panel, .discovery-section, .tag-filter-menu, .tag-suggestions'),
  });
  applyLockState();
  return lenis;
}

export function destroySmoothScroll() {
  lenis?.destroy();
  lenis = null;
}

export function getLenis() {
  return lenis;
}

export function scrollToTop({ smooth = false } = {}) {
  if (lenis) {
    lenis.scrollTo(0, smooth ? { duration: 0.9, force: true } : { immediate: true, force: true });
  } else {
    window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
  }
}

// Returns an unlock function; safe to call from effects (cleanup = unlock).
export function lockScroll() {
  lockCount += 1;
  applyLockState();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    applyLockState();
  };
}

export function setScrollPausedByView(paused) {
  pausedByView = paused;
  applyLockState();
}
