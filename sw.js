/* ARPI PWA: РѕС„Р»Р°Р№РЅ-РѕР±РѕР»РѕС‡РєР° РґР»СЏ iPhone/Android. */
const CACHE = 'arpi-shell-v38';
const SHELL = [
  '/',
  '/index.html',
  '/app.js?v=38',
  '/qrcode.min.js?v=33',
  '/style.css?v=36',
  '/extra.css?v=33',
  '/v30.css?v=33',
  '/theme.js?v=33',
  '/icon-192.png',
  '/manifest.webmanifest?v=33',
  '/arpi-pixel-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
  // Файлы скрытого режима нельзя отдавать из старого кэша: после удаления они должны исчезать.
  if (url.pathname === '/tayna.js' || url.pathname === '/tayna.css' ||
      url.pathname.startsWith('/tayna/') || url.pathname === '/vip/badge-tayna-tree.gif') return;

  // Не даём Netlify вставлять свой бейдж «Powered by Netlify» на бесплатном тарифе.
  if (url.pathname.startsWith('/.netlify/')) {
    event.respondWith(new Response('', {
      status: 200,
      headers: { 'Content-Type': 'application/javascript; charset=utf-8' },
    }));
    return;
  }

  if (request.mode === 'navigate') {
    const key = url.pathname === '/' ? '/index.html' : url.pathname;
    // Сначала сеть (чтобы удаление игры сразу отражалось в разметке), кэш — запасной офлайн-вариант.
    const fresh = fetch(request)
      .then((response) => {
        if (!response.ok) throw new Error('bad status');
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(key, copy)).catch(() => {});
        return response;
      })
      .catch(() => caches.match(key, { ignoreSearch: true }).then((hit) =>
        hit || caches.match('/index.html').then((h) => h || caches.match('/'))));
    event.respondWith(fresh);
    return;
  }

  event.respondWith(
    caches.match(request).then((hit) => hit || fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
      }
      return response;
    })),
  );
});



