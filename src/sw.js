/**
 * Artiva service worker (hand-rolled, precache manifest injected by
 * vite-plugin-pwa injectManifest at build time).
 *
 * - Precache: app shell (index.html, hashed JS/CSS, manifest, icons,
 *   offline.html) in a versioned cache derived from the manifest.
 * - Navigations: network-first (fresh deploys win), falling back to the
 *   cached shell offline, then offline.html.
 * - Public catalogue/profile GETs without Authorization:
 *   stale-while-revalidate in a bounded runtime cache.
 * - Everything else API / non-GET / authorized: network only, never
 *   cached. See src/pwa/cacheRules.js (unit-tested).
 * - Updates wait for the user: SKIP_WAITING only on explicit UI action.
 */
import { isApiPath, isCacheablePublicApi, isStaticAssetPath } from './pwa/cacheRules.js';

const PRECACHE_ENTRIES = self.__WB_MANIFEST || [];
const manifestFingerprint = PRECACHE_ENTRIES
  .map((entry) => `${entry.url}@${entry.revision || ''}`)
  .join('|');
let hash = 0;
for (let i = 0; i < manifestFingerprint.length; i += 1) {
  hash = ((hash << 5) - hash + manifestFingerprint.charCodeAt(i)) | 0;
}
const VERSION = `v${(hash >>> 0).toString(36)}`;
const PRECACHE = `artiva-precache-${VERSION}`;
const RUNTIME = `artiva-public-api-${VERSION}`;
const STATIC_RUNTIME = `artiva-static-${VERSION}`;
const KNOWN_CACHES = [PRECACHE, RUNTIME, STATIC_RUNTIME];
const RUNTIME_MAX_ENTRIES = 60;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(PRECACHE);
    const urls = [...new Set(PRECACHE_ENTRIES.map((entry) => entry.url))];
    // Add individually so one missing optional asset cannot fail install.
    await Promise.all(urls.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (response.ok) await cache.put(url, response);
      } catch { /* offline during install: shell retries next visit */ }
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key.startsWith('artiva-') && !KNOWN_CACHES.includes(key))
        .map((key) => caches.delete(key)),
    );
    if (self.registration.navigationPreload) {
      try { await self.registration.navigationPreload.enable(); } catch { /* optional */ }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

// Web push (docs/PUSH_NOTIFICATIONS.md). Payload is JSON from the backend:
// { title, body, url, event, jobId, icon, badge }. A push with no/invalid
// payload still shows a generic notification (userVisibleOnly contract).
self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Artiva update';
  const url = typeof payload.url === 'string' && payload.url.startsWith('/') ? payload.url : '/';
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof payload.body === 'string' ? payload.body : 'You have a new Artiva update.',
    icon: payload.icon || '/icons/pwa/icon-192.png',
    badge: payload.badge || '/icons/pwa/icon-192.png',
    tag: payload.event ? `artiva-${payload.event}-${payload.jobId || 'account'}` : 'artiva-update',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      const clientUrl = new URL(client.url);
      if (clientUrl.origin === self.location.origin && 'focus' in client) {
        if ('navigate' in client && clientUrl.pathname !== url) {
          try { await client.navigate(url); } catch { /* focus only */ }
        }
        return client.focus();
      }
    }
    return self.clients.openWindow(url);
  })());
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

async function staleWhileRevalidate(event, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(event.request);
  const network = fetch(event.request).then(async (response) => {
    if (response.ok) {
      await cache.put(event.request, response.clone());
      trimCache(cacheName, RUNTIME_MAX_ENTRIES).catch(() => {});
    }
    return response;
  });
  if (cached) {
    event.waitUntil(network.catch(() => {}));
    return cached;
  }
  return network;
}

async function navigationHandler(event) {
  try {
    const preload = await event.preloadResponse;
    if (preload) return preload;
    return await fetch(event.request);
  } catch {
    const cache = await caches.open(PRECACHE);
    return (await cache.match('/index.html'))
      || (await cache.match('index.html'))
      || (await cache.match('/offline.html'))
      || new Response('You are offline.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // network only, never cached

  let url;
  try { url = new URL(request.url); } catch { return; }

  if (request.mode === 'navigate') {
    event.respondWith(navigationHandler(event));
    return;
  }

  if (isApiPath(url.pathname)) {
    if (isCacheablePublicApi({
      pathname: url.pathname,
      method: request.method,
      hasAuthorization: request.headers.has('authorization'),
    })) {
      event.respondWith(staleWhileRevalidate(event, RUNTIME));
    }
    // All other API traffic: network only (no respondWith, no cache).
    return;
  }

  if (url.origin === self.location.origin && isStaticAssetPath(url.pathname)) {
    event.respondWith(staleWhileRevalidate(event, STATIC_RUNTIME));
  }
  // Cross-origin and everything else: default network handling.
});
