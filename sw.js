// Radio Passport service worker: makes the game installable and lets it open without a connection.
// Game files: network first (so updates arrive straight away), cached copy when offline.
// Fonts: cached after the first visit. Artworks you own: kept in their own cache (rp-art), so the
// passport and gallery show them offline too. Radio streams and the data APIs are never touched here.
const CACHE = 'rp-shell-v14';
const ART = 'rp-art';
const isArt = u => (u.hostname === 'www.artic.edu' && u.pathname.startsWith('/iiif/')) || u.hostname === 'images.metmuseum.org';
// Ask for a CORS copy first (stored at its real size); fall back to an opaque one.
const getArt = url => fetch(url, { mode: 'cors', credentials: 'omit' }).then(r => r.ok ? r : Promise.reject(r)).catch(() => fetch(url, { mode: 'no-cors', credentials: 'omit' }));
async function artFromCache(url) {
  const c = await caches.open(ART);
  const hit = await c.match(url, { ignoreVary: true });
  if (hit) return hit;
  const res = await getArt(url);
  if (res.ok || res.type === 'opaque') await c.put(url, res.clone());
  return res;
}
const SHELL = ['./', 'index.html', 'css/style.css', 'js/config.js', 'js/game.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-64.png'];

self.addEventListener('install', e => {
  // cache: 'reload' skips the browser's own HTTP cache, so a new version never installs old files
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('rp-') && k !== CACHE && k !== ART).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // cache: 'no-cache' asks GitHub Pages whether the file changed (a tiny request when it hasn't),
    // instead of trusting the browser's copy for up to 10 minutes after an update
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))));
  } else if (isArt(url)) {
    e.respondWith(artFromCache(req.url).catch(() => fetch(req)));
  } else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
  }
});

// The game sends the image addresses of every artwork in the passport; fetch any not yet stored,
// a few at a time, and forget pictures that are no longer in it.
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type !== 'cache-art' || !Array.isArray(d.urls)) return;
  e.waitUntil((async () => {
    const c = await caches.open(ART);
    const want = new Set(d.urls.filter(u => { try { return isArt(new URL(u)); } catch { return false; } }));
    for (const req of await c.keys()) if (!want.has(req.url)) await c.delete(req);
    const have = new Set((await c.keys()).map(r => r.url));
    const todo = [...want].filter(u => !have.has(u));
    const next = async () => { for (let u; (u = todo.shift());) { try { const r = await getArt(u); if (r.ok || r.type === 'opaque') await c.put(u, r); } catch { /* offline: next time */ } } };
    await Promise.all([next(), next(), next()]);
  })());
});
