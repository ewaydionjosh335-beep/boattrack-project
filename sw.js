// BoatTrack lightweight PWA service worker.
// Caches immutable static vendor libraries and icons so QR generation and
// scanning remain reliable on slow campus Wi-Fi, while always letting API
// calls, HTML pages, and app modules hit the live network directly.

const CACHE_NAME = 'boattrack-static-v1';
const STATIC_ASSETS = [
  '/assets/favicon-32.png',
  '/assets/apple-touch-icon.png',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/icons.svg',
  '/js/lib/qrcode.min.js',
  '/js/lib/jsQR.min.js',
  '/js/lib/html2canvas.min.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Only cache-first for static vendor libs and icons; everything else stays live.
  const isStaticVendor = url.pathname.startsWith('/js/lib/') || url.pathname.startsWith('/assets/');
  if (!isStaticVendor) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      });
    })
  );
});
