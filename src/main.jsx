import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts ship with the app, so they work offline (desktop app, installed PWA)
import '@fontsource-variable/inter'
import '@fontsource-variable/lora'
import '@fontsource-variable/lora/wght-italic.css'
import '@fontsource-variable/plus-jakarta-sans'
import './index.css'
import App from './App.jsx'

// The desktop app (Wails) draws its own title bar; CSS reserves room for it.
if (window.go) document.documentElement.classList.add('desktop-app')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// PWA Service Worker Registration (production only, so the dev server is never served stale modules)
// (Skipped in the desktop app, which serves its files itself.)
if ('serviceWorker' in navigator && import.meta.env.PROD && !window.go) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .then(() => console.log('Ayame SW registered'))
      .catch(err => console.log('Ayame SW registration failed', err));
  });
}
