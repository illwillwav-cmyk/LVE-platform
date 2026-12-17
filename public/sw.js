// LVE Service Worker — enables Install to Home Screen on iPhone & Android and caches static assets.
// Never caches /api/* or external Supabase requests (sensitive data is managed by lib/offline-cache.ts).
const CACHE_NAME = 'lve-static-v2'
const PRECACHE = ['/logo.png', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/apple-touch-icon.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/p/')) return

  // Cache-first for immutable static assets & icons
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/logo.png'
  ) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy))
        }
        return res
      })),
    )
  }
})

// Web Push: the scheduled function sends { title, body, url }; a missing or bad payload still shows a plain notice.
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch {}
  event.waitUntil(self.registration.showNotification(data.title || 'LVE', {
    body: data.body || '',
    data: { url: data.url || '/' },
    icon: '/icons/push-icon.png',
    badge: '/icons/push-badge.png',
  }))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const win = wins.find((c) => new URL(c.url).origin === self.location.origin)
    if (win) {
      await win.focus()
      if ('navigate' in win) {
        try { await win.navigate(url); return } catch {}
      }
    }
    await self.clients.openWindow(url)
  })())
})
