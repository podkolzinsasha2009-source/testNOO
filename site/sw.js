const CACHE = 'noo-practice-v10';
const SHELL = ['./', './index.html', './style.css', './app.js', './data.js', './sync.js', './stars.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('noo-practice-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match('./index.html', { cacheName: CACHE })));
    return;
  }
  if (SHELL.some(file => new URL(file, self.registration.scope).href === url.href)) {
    event.respondWith(caches.match(event.request, { cacheName: CACHE }).then(cached => cached || fetch(event.request)));
  }
});
