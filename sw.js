// build: c1797049457a
// Service worker: keeps the whole app on the device so it works with no internet on stage.
importScripts('./sw-files.js');
const CACHE = 'mpt-' + self.APP_FILES_VERSION;

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // add one by one so a single hiccup doesn't lose everything
    await Promise.all(self.APP_FILES.map(u => c.add(new Request(u, { cache: 'reload' })).catch(err => console.warn('cache miss', u, err))));
    const existing = await caches.keys();
    if (!existing.some(k => k.startsWith('mpt-') && k !== CACHE)) self.skipWaiting(); // first install: activate now
  })());
});

self.addEventListener('message', e => {
  if (e.data === 'skipWaiting') self.skipWaiting();
  if (e.data === 'version' && e.ports[0]) e.ports[0].postMessage(self.APP_FILES_VERSION);
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('mpt-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Google APIs go straight to the network
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (req.mode === 'navigate') {
      return (await c.match('./index.html')) || (await c.match('./')) || fetch(req);
    }
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    } catch (err) {
      return new Response('Offline', { status: 503 });
    }
  })());
});
