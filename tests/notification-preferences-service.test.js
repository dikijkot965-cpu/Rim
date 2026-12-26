import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificationPreferencesService } from '../src/application/notification-preferences-service.js';

test('notification settings expose delegated save, close, subscribe and unsubscribe actions', async () => {
  let html = '';
  let clickHandler = null;
  let addCount = 0;
  let removeCount = 0;
  let saved = 0, closed = 0, subscribed = 0, unsubscribed = 0;
  const root = {
    addEventListener(type, handler) { if (type === 'click') { clickHandler = handler; addCount += 1; } },
    removeEventListener(type, handler) { if (type === 'click' && clickHandler === handler) { clickHandler = null; removeCount += 1; } }
  };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new NotificationPreferencesService({
    client: { from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: null, error: null }) }; } },
    getUser: () => ({ id: 'u1' }),
    documentRef: document,
    showModal: value => { html = value; },
    closeModal: () => { closed += 1; },
    windowRef: { document }
  });
  service.saveFromDom = async () => { saved += 1; return { ok: true }; };
  service.subscribePush = async () => { subscribed += 1; return { ok: true }; };
  service.unsubscribePush = async () => { unsubscribed += 1; return { ok: true }; };
  await service.open();
  await service.open();
  assert.equal(addCount, 2);
  assert.equal(removeCount, 1);
  assert.doesNotMatch(html, /\\sonclick\\s*=/i);
  assert.match(html, /data-rim-notification-action="save"/);
  assert.equal(typeof clickHandler, 'function');
  const dispatch = action => clickHandler({ target: { closest: selector => selector === '[data-rim-notification-action]' ? { dataset: { rimNotificationAction: action } } : null } });
  dispatch('save'); dispatch('close'); dispatch('subscribe'); dispatch('unsubscribe');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(saved, 1); assert.equal(closed, 1); assert.equal(subscribed, 1); assert.equal(unsubscribed, 1);
});


test('notification preference load converts thrown transport errors into a Result', async () => {
  const service = new NotificationPreferencesService({
    client: { from() { throw new Error('network unavailable'); } },
    getUser: () => ({ id: 'u1' }),
    showModal() {},
    windowRef: { document: { getElementById() { return null; } } }
  });
  const result = await service.open();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /network unavailable/);
});

test('push subscribe converts browser permission and server exceptions into a Result', async () => {
  const service = new NotificationPreferencesService({
    client: { functions: { invoke: async () => { throw new Error('push endpoint unavailable'); } } },
    getUser: () => ({ id: 'u1' }),
    windowRef: {
      navigator: { serviceWorker: { register: async () => ({ pushManager: {} }), ready: Promise.resolve() } },
      PushManager: class {},
      Notification: { requestPermission: async () => 'granted' },
      isSecureContext: true
    }
  });
  const result = await service.subscribePush();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /push endpoint unavailable/);
});

test('push unsubscribe converts service-worker transport exceptions into a Result', async () => {
  const service = new NotificationPreferencesService({
    client: { functions: { invoke: async () => ({ error: null }) } },
    getUser: () => ({ id: 'u1' }),
    windowRef: { navigator: { serviceWorker: { getRegistration: async () => { throw new Error('registration unavailable'); } } } }
  });
  const result = await service.unsubscribePush();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /registration unavailable/);
});

test('notification preference save converts thrown database errors into a Result', async () => {
  const service = new NotificationPreferencesService({
    client: { from() { return { upsert: async () => { throw new Error('database connection lost'); } }; } },
    getUser: () => ({ id: 'u1' }),
    documentRef: { getElementById: () => ({ checked: true }) }
  });
  const result = await service.saveFromDom();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /database connection lost/);
});

test('unsubscribing a device without a local subscription does not write account-wide push_enabled=false', async () => {
  let writes = 0;
  const service = new NotificationPreferencesService({
    client: { from() { writes += 1; throw new Error('unexpected account-wide preference write'); } },
    getUser: () => ({ id: 'u1' }),
    notify() {},
    windowRef: { navigator: { serviceWorker: { getRegistration: async () => null } } }
  });
  const result = await service.unsubscribePush();
  assert.equal(result.ok, true);
  assert.equal(result.value, false);
  assert.equal(writes, 0);
});


test('push subscribe rejects malformed VAPID public keys before registering a worker', async () => {
  let registered = 0;
  const service = new NotificationPreferencesService({
    client: { functions: { invoke: async () => ({ data: { public_key: 'not-a-valid-key' }, error: null }) } },
    getUser: () => ({ id: 'u1' }),
    windowRef: {
      isSecureContext: true,
      atob: value => globalThis.atob(value),
      navigator: { serviceWorker: {
        register: async () => { registered += 1; return {}; },
        ready: Promise.resolve({ pushManager: {} })
      } },
      PushManager: class {},
      Notification: { requestPermission: async () => 'granted' }
    }
  });
  const result = await service.subscribePush();
  assert.equal(result.ok, false);
  assert.match(result.error.message, /VAPID public key/);
  assert.equal(registered, 0);
});

test('VAPID key rotation removes the old endpoint before subscribing with the new key', async () => {
  const oldKey = new Uint8Array(65); oldKey[0] = 4; oldKey[1] = 1;
  const newKey = new Uint8Array(65); newKey[0] = 4; newKey[1] = 2;
  const encode = bytes => globalThis.btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const calls = [];
  let browserSubscribedKey = null;
  let oldUnsubscribed = false;
  const replacement = {
    endpoint: 'https://push.example/new',
    toJSON: () => ({ endpoint: 'https://push.example/new', keys: { p256dh: 'p256dh', auth: 'auth' } })
  };
  const oldSubscription = {
    endpoint: 'https://push.example/old',
    options: { applicationServerKey: oldKey.buffer },
    unsubscribe: async () => { oldUnsubscribed = true; return true; }
  };
  const pushManager = {
    getSubscription: async () => oldSubscription,
    subscribe: async options => { browserSubscribedKey = options.applicationServerKey; return replacement; }
  };
  const service = new NotificationPreferencesService({
    client: { functions: { invoke: async (_name, { body }) => {
      calls.push([body.action, body.endpoint || null]);
      if (body.action === 'public_key') return { data: { public_key: encode(newKey) }, error: null };
      return { data: { unsubscribed: true }, error: null };
    } } },
    getUser: () => ({ id: 'u1' }),
    notify() {},
    windowRef: {
      isSecureContext: true,
      atob: value => globalThis.atob(value),
      navigator: { serviceWorker: {
        register: async () => ({ scope: 'https://rim.example/' }),
        ready: Promise.resolve({ pushManager })
      } },
      PushManager: class {},
      Notification: { requestPermission: async () => 'granted' }
    }
  });
  const result = await service.subscribePush();
  assert.equal(result.ok, true, result.error?.message || 'push subscription failed without an error');
  assert.equal(oldUnsubscribed, true);
  assert.deepEqual(new Uint8Array(browserSubscribedKey), newKey);
  assert.deepEqual(calls.map(call => call[0]), ['public_key', 'unsubscribe', 'subscribe']);
  assert.equal(calls[1][1], 'https://push.example/old');
});


test('concurrent push subscribe clicks share one browser and server registration operation', async () => {
  const publicKeyBytes = new Uint8Array(65); publicKeyBytes[0] = 4;
  const publicKey = globalThis.btoa(String.fromCharCode(...publicKeyBytes)).replace(/=/g, '');
  let permissionRequests = 0;
  let registrations = 0;
  let browserSubscriptions = 0;
  const actions = [];
  const subscription = {
    endpoint: 'https://push.example/concurrent',
    toJSON: () => ({ endpoint: 'https://push.example/concurrent', keys: { p256dh: 'p256dh', auth: 'auth' } })
  };
  const pushManager = {
    getSubscription: async () => null,
    subscribe: async () => { browserSubscriptions += 1; return subscription; }
  };
  const service = new NotificationPreferencesService({
    client: { functions: { invoke: async (_name, { body }) => {
      actions.push(body.action);
      if (body.action === 'public_key') return { data: { public_key: publicKey }, error: null };
      return { data: { subscribed: true }, error: null };
    } } },
    getUser: () => ({ id: 'u1' }),
    notify() {},
    windowRef: {
      isSecureContext: true,
      atob: value => globalThis.atob(value),
      navigator: { serviceWorker: {
        register: async () => { registrations += 1; return {}; },
        ready: Promise.resolve({ pushManager })
      } },
      PushManager: class {},
      Notification: { requestPermission: async () => { permissionRequests += 1; return 'granted'; } }
    }
  });
  const first = service.subscribePush();
  const second = service.subscribePush();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(permissionRequests, 1);
  assert.equal(registrations, 1);
  assert.equal(browserSubscriptions, 1);
  assert.deepEqual(actions, ['public_key', 'subscribe']);
});


test('notification modal listeners move with replaced roots and dispose cleanly', async () => {
  let firstRemoved = 0;
  let secondRemoved = 0;
  const first = { addEventListener() {}, removeEventListener() { firstRemoved += 1; } };
  const second = { addEventListener() {}, removeEventListener() { secondRemoved += 1; } };
  let root = first;
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const service = new NotificationPreferencesService({
    client: { from() { return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: {}, error: null }) }; } },
    getUser: () => ({ id: 'u1' }),
    documentRef: document,
    showModal() {},
    windowRef: { document }
  });
  await service.open();
  root = second;
  await service.open();
  assert.equal(firstRemoved, 1);
  service.dispose();
  assert.equal(secondRemoved, 1);
});

test('notification service returns controlled errors when the Supabase client is absent', async () => {
  const service = new NotificationPreferencesService({ getUser: () => ({ id: 'u1' }) });
  assert.equal((await service.open()).ok, false);
  assert.equal((await service.subscribePush()).ok, false);
  assert.equal((await service.unsubscribePush()).ok, false);
  assert.equal((await service.saveFromDom({ messages_enabled: true })).ok, false);
});
