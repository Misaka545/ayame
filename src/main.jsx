import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts ship with the app, so they work offline (desktop app, installed PWA)
import '@fontsource-variable/inter'
import '@fontsource-variable/lora'
import '@fontsource-variable/lora/wght-italic.css'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import App from './App.jsx'
import { Capacitor } from '@capacitor/core'
import { playOpeningScene } from './lib/openingScene'

// The desktop app (Wails) draws its own title bar; CSS reserves room for it.
if (window.go) document.documentElement.classList.add('desktop-app')
// The Android app draws under the status bar; CSS keeps content below it.
if (Capacitor.isNativePlatform()) document.documentElement.classList.add('native-app')

// Android's font size setting enlarges text in the WebView but not lengths in
// rem or px, so boxes sized for text (library cards) would cut it off. The
// root's font is set to 16px in CSS; whatever it comes out as is that factor.
const textScale = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
if (textScale > 1.01) document.documentElement.style.setProperty('--text-scale', textScale.toFixed(3))

const start = () =>
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )

// The phone app opens with a short scene that carries on from the launch
// screen; the app starts underneath once the scene is on screen. (In
// development, add ?opening to the address to see it.)
if (Capacitor.isNativePlatform() || (import.meta.env.DEV && new URLSearchParams(location.search).has('opening'))) {
  playOpeningScene().then(start)
} else {
  start()
}

// PWA Service Worker Registration (production only, so the dev server is never served stale modules)
// (Skipped in the desktop and Android apps, which ship their files.)
if ('serviceWorker' in navigator && import.meta.env.PROD && !window.go && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Ayame SW registered'))
      .catch(err => console.log('Ayame SW registration failed', err));
  });
}
