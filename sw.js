// The old single-page app registered this file. This version removes it and its cache.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all(['imagetoolkit-v1', 'imagetoolkit-v2'].map((name) => caches.delete(name)))
    .then(() => self.registration.unregister()));
});
