/// <reference lib="webworker" />
// The service worker, built by vite-plugin-pwa (injectManifest). It keeps the app's own files
// so an installed app opens without the network; the API is never cached.
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { showAppBadge } from './lib/badge'

declare let self: ServiceWorkerGlobalScope

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// BrowserRouter paths are not files: any page load gets index.html, and the router takes it from there
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }))

// A push from the API (PushServiceImpl): { title, body, url, unread }
self.addEventListener('push', (event) => {
  let data: { title?: string; body?: string; url?: string; unread?: number }
  try {
    data = event.data?.json() ?? {}
  } catch {
    data = { body: event.data?.text() }
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(data.title ?? 'Khronos', {
        body: data.body,
        icon: '/pwa-192x192.png',
        data: { url: data.url ?? '/' },
      })
      // The worker's unread count on the app's icon, even with the app closed (src/lib/badge.ts)
      if (typeof data.unread === 'number') await showAppBadge(data.unread, self.navigator)
      // An open app refreshes its list of notifications and the unread badge
      for (const client of await self.clients.matchAll({ type: 'window' })) client.postMessage({ type: 'PUSH_RECEIVED' })
    })(),
  )
})

// A tap brings the app forward on the page the notification is about. An open window is moved there
// by the app itself (PushNavigation), without a reload, so nothing typed in it is lost
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url: string = event.notification.data?.url ?? '/'
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin)
      if (open) {
        await open.focus()
        open.postMessage({ type: 'OPEN_URL', url })
        return
      }
      await self.clients.openWindow(url)
    })(),
  )
})

// A new version waits until the user accepts it from the update banner (UpdatePrompt)
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})
