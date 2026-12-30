// Keeps one complete version of the app on the phone; never caches /api.
// The server fills in the version from the contents of the files, so every change is a new version by itself.
const CACHE = 'trip-__VERSION__';
const SHELL = ['/', '/app.js', '/icons.js', '/komoot.js', '/places.js', '/recipes.js', '/day.js', '/kinds.js', '/group.js', '/costs.js', '/names.js', '/rejoin.js', '/speech.js', '/mic-worklet.js', '/style.css', '/manifest.webmanifest', '/icons/sledge-192.png', '/home', '/home.js', '/home.css', '/cal.js', '/home.webmanifest',
  '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css'];

self.addEventListener('install', e => {
  // Straight from the server: a CDN (Cloudflare) may tell phones to keep files for hours, and a new version
  // must never be put together from old files. The unique ?v= also gets past anything the CDN stored, such as an error.
  const once = `${CACHE}-${Date.now()}`;
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(async p => {
    const res = await fetch(`${p}?v=${once}`, { cache: 'reload' });
    if (!res.ok) throw new Error(`${p}: ${res.status}`);
    await c.put(p, res);
  }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || /^\/(trip\/\w+\/|home\/)?(api|ai|cal)\//.test(url.pathname)) return;
  const key = e.request.mode === 'navigate' ? (/^\/home(\/|$)/.test(url.pathname) ? '/home' : '/') : e.request;
  e.respondWith(caches.open(CACHE).then(async cache => {
    // a stored file is never swapped on its own: old and new files must not mix. Updates come as a whole new version.
    const cached = await cache.match(key);
    if (cached) return cached;
    const res = await fetch(e.request);
    if (res.ok) cache.put(key, res.clone());
    return res;
  }));
});
