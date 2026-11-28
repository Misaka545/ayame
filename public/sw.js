const CACHE_NAME = 'ayame-cache-v3';

// Install: just activate immediately
self.addEventListener('install', () => {
  self.skipWaiting();
});

// Activate: clear old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) => {
      return Promise.all(
        names.filter((name) => name !== CACHE_NAME)
             .map((name) => caches.delete(name))
      );
    })
  );
  self.clients.claim();
});

// Fetch: Network-first strategy for same-origin assets only.
// Cross-origin traffic (Firestore, Google auth, avatars) is left to the browser:
// Firestore has its own offline cache, and caching its streaming requests wastes storage.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        // Clone and cache successful responses for offline use
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, clone).catch(err => {
              console.warn('Cache put failed:', err);
            });
          });
        }
        return response;
      })
      .catch(async () => {
        // Offline: try cached version; for page navigations fall back to the app shell
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const shell = await caches.match('/');
          if (shell) return shell;
        }
        return Response.error();
      })
  );
});
