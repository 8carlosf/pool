// The service worker: keeps a copy of the game, so it opens without a connection. The build puts FILES and CACHE in front.
self.addEventListener('install', e => {
  self.skipWaiting()
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))))
})

self.addEventListener('activate', e => {
  // Other projects on the same address have caches of their own.
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('pool-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', e => {
  const { method, mode, url } = e.request
  if (method !== 'GET' || !url.startsWith(self.registration.scope)) return
  // The newest page when there is a connection, so both players of an online match run the same version.
  if (mode === 'navigate') e.respondWith(fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(4000) }).catch(() => caches.match('./')))
  else e.respondWith(caches.match(e.request).then(hit => hit ?? fetch(e.request)))
})
