// Service worker: offline cache for the web app shell + Web Push notifications.
const CACHE = 'pomotask-v2';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './icon.svg', './manifest.webmanifest'])));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache the API; only same-origin GETs of the app itself.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    // Network first so updates arrive; fall back to cache when offline.
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((hit) => hit || caches.match('./index.html'))),
  );
});

// Push from the Pomotask server (timer end, task reminders).
self.addEventListener('push', (e) => {
  let data = { title: 'Pomotask', body: '' };
  try {
    data = Object.assign(data, e.data ? e.data.json() : {});
  } catch {
    /* plain text payload */
  }
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body, tag: data.tag, icon: './icon.svg', badge: './icon.svg', renotify: true }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    }),
  );
});
