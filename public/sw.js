// Only cache Vite's immutable public bundles. Never store navigation or API responses.
const cacheName = 'pms-static-v1-' + self.registration.scope;
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  const path = request.url.slice(self.registration.scope.length);
  if (!/^assets\/[\w.-]+-[\w-]{8,}\.(?:js|css)$/.test(path)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const hit = await cache.match(request);
      if (hit) return hit;
      const response = await fetch(request);
      if (
        response.ok &&
        !response.redirected &&
        /javascript|text\/css/.test(response.headers.get('Content-Type'))
      ) {
        try {
          await cache.put(request, response.clone());
          const keys = await cache.keys();
          await Promise.all(keys.slice(0, Math.max(0, keys.length - 64)).map((key) => cache.delete(key)));
        } catch {
          /* A full cache must not prevent the app from loading. */
        }
      }
      return response;
    })(),
  );
});
