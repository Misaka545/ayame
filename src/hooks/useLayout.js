import { useEffect, useState } from 'react';

/** True while the media query matches; follows window resizes. */
export function useMediaQuery(query) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (e) => setMatches(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}

// Phone-sized screens get the bottom tab bar instead of the sidebar.
export const useIsMobile = () => useMediaQuery('(max-width: 768px)');

const COLLAPSE_KEY = 'ayame-sidebar-collapsed';

/**
 * Sidebar collapsed to an icon rail: the user's choice (remembered), forced
 * on windows too narrow for the full sidebar.
 */
export function useSidebarCollapsed() {
  const narrow = useMediaQuery('(max-width: 1100px)');
  const [chosen, setChosen] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const toggle = () =>
    setChosen((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        // just won't be remembered
      }
      return !c;
    });

  return { collapsed: narrow || chosen, toggle };
}
