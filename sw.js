const CACHE_NAME = 'ak-akash-studio-v12';
const APP_SHELL = [
  './',
  './index.html',
  './studio.html',
  './manifest.webmanifest',
  './assets/logo.png',
  './css/styles.css',
  './css/studio.css',
  './js/songs.js',
  './js/offline.js',
  './js/sfx.js',
  './js/app.js',
  './js/studio.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Let /music/ audio requests pass straight to the network (preserves Range requests)
  if (url.pathname.includes('/music/') || event.request.headers.has('range')) {
    return;
  }

  // Only handle same-origin GET requests
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) {
    return;
  }

  // Network-first for app shell so updates apply immediately, falling back to cache offline
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});
