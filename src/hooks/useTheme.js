import { useEffect, useState } from 'react';
import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';

// MainActivity's AppWindowPlugin
const AppWindow = registerPlugin('AppWindow');

function loadTheme() {
  try {
    return localStorage.getItem('theme') || 'dark';
  } catch {
    return 'dark';
  }
}

// Light/dark theme stored in localStorage and applied to <html data-theme>.
export function useTheme() {
  const [theme, setTheme] = useState(loadTheme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('theme', theme);
    } catch {
      // Storage may be unavailable (private mode); theme still applies for this session
    }
    const background = theme === 'dark' ? '#0f1012' : '#f3efe8';
    const metaTheme = document.getElementById('theme-color-meta');
    if (metaTheme) metaTheme.setAttribute('content', background);
    // Android: status bar icons readable on the current theme, over the
    // theme's colour where the page doesn't reach under the bars
    if (Capacitor.isNativePlatform()) {
      SystemBars.setStyle({ style: theme === 'dark' ? SystemBarsStyle.Dark : SystemBarsStyle.Light })
        .catch(() => {})
        .then(() => AppWindow.setBackground({ color: background }))
        .catch(() => {});
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  return { theme, setTheme, toggleTheme };
}
