const CACHE_NAME = 'jarvis-v3.9';
const ASSETS = [
  '/',
  '/static/styles.css?v=3.9',
  '/static/app.js?v=3.9',
  '/static/icon-192.png',
  '/static/icon-512.png',
  '/manifest.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.map((k) => k !== CACHE_NAME ? caches.delete(k) : null)
    ))
  );
  return self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  // Always network-first / direct network for API endpoints
  if (
    e.request.url.includes('/api/') || 
    e.request.url.includes('/query') || 
    e.request.url.includes('/status') || 
    e.request.url.includes('/health') || 
    e.request.url.includes('/notes') || 
    e.request.url.includes('/contacts') || 
    e.request.url.includes('/ws')
  ) {
    return;
  }
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
