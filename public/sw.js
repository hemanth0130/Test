// Offline support. Network first, so updates show up at once; the cache is the fallback.
const CACHE = 'imagetoolkit-v3';
const ASSETS = [
  './', 'image-to-pdf/', 'compress-image/', 'history/',
  'styles/main.css', 'icons/icon.svg', 'icons/icon-192.png',
  ...['moved', 'theme', 'core', 'app', 'images', 'home', 'image-to-pdf', 'compress-image', 'history'].map((name) => `scripts/${name}.js`),
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('imagetoolkit-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request)
    .then((response) => {
      if (response.ok && !response.redirected && !new URL(request.url).search) {
        const copy = response.clone();
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
      }
      return response;
    })
    .catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error()));
});
