// Fetch one complete build before taking over, even with other tabs open.
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(config.cache)
      await cache.addAll(config.urls.map((url) => new Request(url, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys()
      // Remove only content-hashed app builds, including the previous name.
      await Promise.all(
        keys
          .filter((k) => /^instru(?:phobe|phone)-[0-9a-f]{12}$/.test(k) && k !== config.cache)
          .map((k) => caches.delete(k)),
      )
      // Serve the new build on next navigation. Never reload an unsaved take.
      await self.clients.claim()
    })(),
  )
})
self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || url.search) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (!config.urls.includes(path)) return
  event.respondWith(
    caches.open(config.cache).then(async (cache) => (await cache.match(path)) || fetch(request)),
  )
})
