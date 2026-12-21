'use strict';

const CACHE_NAME = 'sundayroom-sing-shell-v1';
const SHELL_PATHS = [
  '/sing.html',
  '/css/sing.css',
  '/js/qr.js',
  '/js/guest-link.js',
  '/js/lyrics-utils.js',
  '/js/cdg-player.js',
  '/js/audio-engine.js',
  '/js/pitch-shift-worklet.js',
  '/js/encore.js',
  '/js/vocal-range.js',
  '/js/sing.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_PATHS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith('sundayroom-sing-shell-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const isSingPage = request.mode === 'navigate' && url.pathname === '/sing.html';
  const isShellAsset = SHELL_PATHS.includes(url.pathname);
  if (!isSingPage && !isShellAsset) return;

  event.respondWith(
    caches.match(request, { ignoreSearch: isSingPage }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
