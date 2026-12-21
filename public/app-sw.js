const CACHE_NAME = 'sundayroom-app-shell-v1';
const CACHE_URLS = [
  '/',
  '/index.html',
  '/sing.html',
  '/guest.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/app-sw.js',
  '/css/stage.css',
  '/css/sing.css',
  '/js/audio-engine.js',
  '/js/pitch-shift-worklet.js',
  '/js/cdg-player.js',
  '/js/encore.js',
  '/js/guest-link.js',
  '/js/guest.js',
  '/js/lyrics-utils.js',
  '/js/qr.js',
  '/js/sing.js',
  '/js/vocal-range.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(CACHE_URLS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (response.ok) await cache.put(url, response);
      } catch {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !CACHE_URLS.includes(url.pathname)) return;
  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.ok) {
        const cache = await caches.open(CACHE_NAME);
        await cache.put(url.pathname, response.clone());
      }
      return response;
    } catch {
      return caches.match(request, { ignoreSearch: true });
    }
  })());
});
