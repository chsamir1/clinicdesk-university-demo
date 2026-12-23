// ClinicDesk service worker for the installable Doctor Panel (P-R05).
// It caches only static app files (scripts, styles, fonts, icons). It never
// caches API answers or patient data. Offline, pages show 'You are offline'.
const CACHE = 'clinicdesk-static-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

const isStatic = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname === '/favicon.png' || url.pathname.startsWith('/brand/') || url.pathname === '/doctor.webmanifest');

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return; // never cached

  if (isStatic(url)) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })),
    );
    return;
  }

  if (req.mode === 'navigate') {
    // The app shell (index.html) holds no patient data; keep the last copy for offline use.
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/__shell', copy));
          return res;
        })
        .catch(() => caches.match('/__shell').then((hit) => hit || new Response('<!doctype html><title>Offline</title><p style="font-family:sans-serif;padding:24px">You are offline.</p>', { headers: { 'content-type': 'text/html' } }))),
    );
  }
});
