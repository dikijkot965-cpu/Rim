import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');

function createWorker({ failMatchAll = false } = {}) {
  const listeners = new Map();
  const notifications = [];
  const opened = [];
  const clients = [];
  const network = { offline: false };
  let networkFetches = 0;
  const stores = new Map();
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name);
      return {
        async match(request) {
          const key = typeof request === 'string' ? request : request.url;
          return store.get(key);
        },
        async put(request, response) {
          const key = typeof request === 'string' ? request : request.url;
          store.set(key, response);
        }
      };
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) { return stores.delete(name); }
  };
  const self = {
    location: { origin: 'https://rim.example' },
    registration: {
      scope: 'https://rim.example/',
      showNotification: async (title, options) => {
        notifications.push({ title, options });
      }
    },
    skipWaiting: async () => {},
    clients: {
      claim: async () => {},
      matchAll: async () => {
        if (failMatchAll) throw new Error('client enumeration unavailable');
        return clients;
      },
      openWindow: async url => {
        opened.push(url);
        return { url };
      }
    },
    addEventListener: (name, callback) => listeners.set(name, callback)
  };
  vm.runInNewContext(source, {
    self, URL, Date, caches,
    fetch: async request => {
      if (network.offline) throw new Error('offline');
      const url = typeof request === 'string' ? request : request.url;
      return { ok: true, type: 'basic', url, version: ++networkFetches, clone() { return this; } };
    },
    Response: { error: () => ({ ok: false, offline: true }) }
  });
  return { listeners, notifications, opened, clients, network, stores };
}

function pushEvent(payload, { malformed = false } = {}) {
  return {
    data: {
      json() {
        if (malformed) throw new Error('invalid JSON');
        return payload;
      }
    },
    waitUntil(promise) {
      this.pending = promise;
    }
  };
}

function notificationClickEvent(url) {
  return {
    notification: {
      data: { url },
      close() {}
    },
    waitUntil(promise) {
      this.pending = promise;
    }
  };
}

test('push notification rejects protocol-relative and external navigation URLs', async () => {
  for (const unsafeUrl of ['//attacker.example/path', 'https://attacker.example/', 'javascript:alert(1)', '/\\\\attacker.example/']) {
    const worker = createWorker();
    const event = pushEvent({ url: unsafeUrl });
    worker.listeners.get('push')(event);
    await event.pending;
    assert.equal(worker.notifications[0].options.data.url, '/');
  }
});

test('push notification preserves a same-origin app route and query', async () => {
  const worker = createWorker();
  const event = pushEvent({ url: '/messages?chat=42#latest' });
  worker.listeners.get('push')(event);
  await event.pending;
  assert.equal(worker.notifications[0].options.data.url, '/messages?chat=42#latest');
});

test('push payload cannot load a remote notification icon', async () => {
  const worker = createWorker();
  const event = pushEvent({
    url: '/messages',
    icon: 'https://tracker.example/pixel.png'
  });
  worker.listeners.get('push')(event);
  await event.pending;
  assert.equal(worker.notifications[0].options.icon, '/icons/icon-192.png');
});

test('malformed push payload falls back to a safe generic notification', async () => {
  const worker = createWorker();
  const event = pushEvent(null, { malformed: true });
  worker.listeners.get('push')(event);
  await event.pending;
  assert.equal(worker.notifications[0].title, 'РИМ');
  assert.equal(worker.notifications[0].options.body, 'Новое событие');
  assert.equal(worker.notifications[0].options.data.url, '/');
});

test('notification click revalidates stored URL before opening a window', async () => {
  const worker = createWorker();
  const event = notificationClickEvent('//attacker.example/landing');
  worker.listeners.get('notificationclick')(event);
  await event.pending;
  assert.deepEqual(worker.opened, ['/']);
});

test('notification click navigates an existing app window to a safe route', async () => {
  const worker = createWorker();
  const calls = [];
  worker.clients.push({
    navigate: async url => calls.push(['navigate', url]),
    focus: async () => calls.push(['focus'])
  });
  const event = notificationClickEvent('/settings/privacy');
  worker.listeners.get('notificationclick')(event);
  await event.pending;
  assert.deepEqual(calls, [['navigate', '/settings/privacy'], ['focus']]);
  assert.deepEqual(worker.opened, []);
});

test('a stale window that rejects navigation does not block opening a fresh window', async () => {
  const worker = createWorker();
  worker.clients.push({
    navigate: async () => { throw new Error('client closed'); },
    focus: async () => { throw new Error('client closed'); }
  });
  const event = notificationClickEvent('/chats');
  worker.listeners.get('notificationclick')(event);
  await event.pending;
  assert.deepEqual(worker.opened, ['/chats']);
});

test('a focus-only window is not reused without navigating to the notification route', async () => {
  const worker = createWorker();
  let focusCalls = 0;
  worker.clients.push({ focus: async () => { focusCalls += 1; } });
  const event = notificationClickEvent('/settings/privacy');
  worker.listeners.get('notificationclick')(event);
  await event.pending;
  assert.equal(focusCalls, 0);
  assert.deepEqual(worker.opened, ['/settings/privacy']);
});

test('notification click opens a safe destination if window enumeration fails', async () => {
  const worker = createWorker({ failMatchAll: true });
  const event = notificationClickEvent('/messages?chat=7');
  worker.listeners.get('notificationclick')(event);
  await event.pending;
  assert.deepEqual(worker.opened, ['/messages?chat=7']);
});


test('service worker caches a same-origin app shell and reopens it when navigation is offline', async () => {
  const worker = createWorker();
  const install = { waitUntil(promise) { this.pending = promise; } };
  worker.listeners.get('install')(install);
  await install.pending;

  worker.network.offline = true;
  const navigation = {
    request: { method: 'GET', mode: 'navigate', url: 'https://rim.example/chats' },
    respondWith(promise) { this.pending = promise; }
  };
  worker.listeners.get('fetch')(navigation);
  const response = await navigation.pending;
  assert.equal(response.url, 'https://rim.example/');
  assert.equal(response.ok, true);
});

test('service worker caches only same-origin static app assets, not API requests', async () => {
  const worker = createWorker();
  const asset = {
    request: { method: 'GET', mode: 'cors', url: 'https://rim.example/assets/css/rim.css' },
    respondWith(promise) { this.pending = promise; }
  };
  worker.listeners.get('fetch')(asset);
  const firstAsset = await asset.pending;
  assert.equal(firstAsset.version, 1);
  assert.ok(worker.stores.get('rim-shell-v1').has('https://rim.example/assets/css/rim.css'));

  const refreshedAsset = {
    request: { method: 'GET', mode: 'cors', url: 'https://rim.example/assets/css/rim.css' },
    respondWith(promise) { this.pending = promise; }
  };
  worker.listeners.get('fetch')(refreshedAsset);
  const freshResponse = await refreshedAsset.pending;
  assert.equal(freshResponse.version, 2, 'online requests must refresh stale cached assets');

  worker.network.offline = true;
  const offlineAsset = {
    request: { method: 'GET', mode: 'cors', url: 'https://rim.example/assets/css/rim.css' },
    respondWith(promise) { this.pending = promise; }
  };
  worker.listeners.get('fetch')(offlineAsset);
  const cachedAsset = await offlineAsset.pending;
  assert.equal(cachedAsset.url, 'https://rim.example/assets/css/rim.css');
  assert.equal(cachedAsset.ok, true);
  assert.equal(cachedAsset.version, 2, 'offline fallback must use the most recently refreshed asset');

  const api = {
    request: { method: 'GET', mode: 'cors', url: 'https://rim.example/rest/v1/chat_messages' },
    respondWith() { throw new Error('API requests must not be intercepted or cached'); }
  };
  worker.listeners.get('fetch')(api);
});
