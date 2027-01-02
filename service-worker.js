/* RIM Web Push: notification navigation and assets stay on this origin. */
const APP_ORIGIN = self.location.origin;

function safeAppPath(value, fallback = '/') {
  if (typeof value !== 'string' || value.length > 2048) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback;

  try {
    const url = new URL(value, APP_ORIGIN);
    if (url.origin !== APP_ORIGIN || url.username || url.password) return fallback;
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return fallback;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return fallback;
  }
}


const SHELL_CACHE = 'rim-shell-v1';
const CACHE_PREFIX = 'rim-shell-';

function appShellUrl(path = './') {
  return new URL(path, self.registration?.scope || `${APP_ORIGIN}/`).href;
}

function isStaticAppAsset(url) {
  if (url.origin !== APP_ORIGIN) return false;
  return url.pathname.includes('/assets/')
    || url.pathname.includes('/icons/')
    || url.pathname.endsWith('/manifest.json');
}

async function cacheSuccessfulResponse(cache, request, response) {
  if (response?.ok && response.type !== 'opaque') {
    try { await cache.put(request, response.clone()); } catch { /* Cache failures must not break network requests. */ }
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const shell = appShellUrl('./');
    try {
      const response = await fetch(shell, { cache: 'reload' });
      await cacheSuccessfulResponse(cache, shell, response);
    } catch {
      // Installation can complete; a later successful navigation seeds the shell.
    }
    if (typeof self.skipWaiting === 'function') await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(CACHE_PREFIX) && key !== SHELL_CACHE)
      .map(key => caches.delete(key)));
    if (typeof self.clients?.claim === 'function') await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== APP_ORIGIN) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(SHELL_CACHE);
      const shell = appShellUrl('./');
      try {
        const response = await fetch(request);
        if (response?.ok) await cacheSuccessfulResponse(cache, shell, response);
        return response;
      } catch {
        const cached = await cache.match(shell) || await cache.match(appShellUrl('index.html'));
        return cached || Response.error();
      }
    })());
    return;
  }

  if (!isStaticAppAsset(url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    try {
      const response = await fetch(request);
      return await cacheSuccessfulResponse(cache, request, response);
    } catch {
      const cached = await cache.match(request);
      return cached || Response.error();
    }
  })());
});

function readPushPayload(data) {
  const fallback = { title: 'РИМ', body: 'Новое событие', url: '/' };
  if (!data) return fallback;
  try {
    const value = data.json();
    return value && typeof value === 'object' && !Array.isArray(value)
      ? { ...fallback, ...value }
      : fallback;
  } catch {
    return fallback;
  }
}

self.addEventListener('push', event => {
  const payload = readPushPayload(event.data);
  const title = String(payload.title || 'РИМ').slice(0, 80);
  const body = String(payload.body || 'Новое событие').slice(0, 180);
  const url = safeAppPath(payload.url);
  const icon = safeAppPath(payload.icon, '/icons/icon-192.png');

  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon,
    badge: '/icons/icon-192.png',
    tag: String(payload.tag || 'rim-notification').slice(0, 100),
    renotify: true,
    timestamp: Date.now(),
    data: { url }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = safeAppPath(event.notification.data?.url);
  event.waitUntil((async () => {
    let windows = [];
    try {
      windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    } catch {
      // A failed client enumeration must not discard the notification destination.
    }

    for (const client of windows) {
      // Focusing without navigating leaves the user on an unrelated screen.
      // Only a successful same-origin navigation is a reason to reuse a window.
      if (typeof client.navigate !== 'function') continue;
      try {
        await client.navigate(target);
        if (typeof client.focus === 'function') await client.focus();
        return;
      } catch {
        // A stale or closed client must not prevent another window from opening.
      }
    }

    if (typeof self.clients.openWindow === 'function') await self.clients.openWindow(target);
  })());
});
