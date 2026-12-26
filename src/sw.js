// version and paths are injected by scripts/build-worker.js.
const prefix = 'krikbuzz-shell-';
const nameOfCache = prefix + version;
self.addEventListener('install', event => {
  event.waitUntil(caches.open(nameOfCache).then(cache => cache.addAll(
    paths.map(path => new Request(path, {credentials:'omit', cache:'reload', redirect:'error'}))
  )));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== nameOfCache) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || request.headers.has('Authorization') ||
      url.origin !== self.location.origin || url.search || !paths.includes(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(nameOfCache);
    // Let online visits discover new releases. Never store runtime responses.
    if (url.pathname === '/') {
      try { return await fetch(request); }
      catch { return (await cache.match('/')) || Response.error(); }
    }
    return (await cache.match(url.pathname)) || fetch(request);
  })());
});
