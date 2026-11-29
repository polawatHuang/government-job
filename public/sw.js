// Service worker: offline app shell, smart caching, and Web Push.
// Bump on deploys that change cached files (old caches are cleared on activate).
const VERSION = 'v4-11';
const SHELL = `shell-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;
const PRECACHE = [
  '/', '/offline.html', '/exam-offline.html', '/manifest.webmanifest',
  '/css/app.css?v=1', '/js/app.js?v=1', '/js/lib.js', '/js/widgets.js', '/js/pages/home.js', '/js/pages/exam-offline.js',
  '/img/logo.svg', '/img/icon-192.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (![SHELL, RUNTIME].includes(key)) await caches.delete(key);
    await self.clients.claim();
  })());
});

async function staleWhileRevalidate(req) {
  const cache = await caches.open(RUNTIME);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
  return hit || net;
}

async function networkFirst(req, fallback) {
  const cache = await caches.open(RUNTIME);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    return (await cache.match(req)) || (await caches.match(req, { ignoreSearch: true })) || (fallback ? caches.match(fallback) : Response.error());
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Live data and private media always go to the network.
  if (url.origin === self.location.origin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/webhooks/'))) return;
  if (req.mode === 'navigate') { event.respondWith(networkFirst(req, '/offline.html')); return; }
  const sameOrigin = url.origin === self.location.origin;
  // Our own code changes on every deploy: always try the network, use the cache only offline.
  if (sameOrigin && /\.(css|js|json|webmanifest)$/.test(url.pathname)) { event.respondWith(networkFirst(req)); return; }
  // Same-origin images: serve fast from cache, refresh in the background.
  // Cross-origin requests (CDNs, fonts, map tiles) are left to the browser: fetching them from the
  // worker would be blocked by the page's connect-src CSP and break charts, maps and fonts.
  if (sameOrigin && (/\.(svg|png|jpg|webp|woff2?)$/.test(url.pathname) || url.pathname.startsWith('/media/stories/'))) event.respondWith(staleWhileRevalidate(req));
});

// ---------- Web Push ----------
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: event.data?.text() }; }
  event.waitUntil(self.registration.showNotification(data.title || 'สอบติด.ไทย', {
    body: data.body || '', icon: '/img/icon-192.png', badge: '/img/icon-192.png', tag: data.tag, data: { url: data.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = all.find((c) => c.url === url);
    if (same) return same.focus();
    return self.clients.openWindow(url);
  })());
});
