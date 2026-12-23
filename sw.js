// build: a5627d3328f0
// Service worker: keeps the whole app on the device so it works with no internet on stage.
importScripts('./sw-files.js');
const CACHE = 'mpt-' + self.APP_FILES_VERSION;

async function fetchInto(c, u) {
  for (let left = 2; ; left--) {
    try { return await c.add(new Request(u, { cache: 'reload' })); }
    catch (err) { if (!left) throw new Error(`${u}: ${err.message}`); await new Promise(ok => setTimeout(ok, 700)); }
  }
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    // All or nothing (v1.69.0): if any file can't be fetched after a few tries this install fails, and the
    // version already on the device stays in charge with all of its files.
    const had = await caches.has(CACHE);
    try {
      const c = await caches.open(CACHE);
      await Promise.all(self.APP_FILES.map(u => fetchInto(c, u)));
    } catch (err) {
      console.warn('update not installed', err);
      if (!had) await caches.delete(CACHE);   // only the part-filled copy made just now
      throw err;
    }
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
