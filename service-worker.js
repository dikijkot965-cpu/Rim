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
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (typeof client.navigate === 'function') {
        try {
          await client.navigate(target);
          await client.focus();
          return;
        } catch {
          // A stale or closed client must not prevent another window from opening.
          continue;
        }
      }
      if (typeof client.focus === 'function') {
        try {
          await client.focus();
          return;
        } catch {
          // Continue to another client or open a new window.
        }
      }
    }
    if (typeof self.clients.openWindow === 'function') await self.clients.openWindow(target);
  })());
});
