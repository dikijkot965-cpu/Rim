import test from 'node:test';
import assert from 'node:assert/strict';
import { NotificationPreferencesService } from '../src/application/notification-preferences-service.js';

test('notification settings expose delegated save, close, subscribe and unsubscribe actions', async () => {
  let html = '';
  let clickHandler = null;
  let saved = 0, closed = 0, subscribed = 0, unsubscribed = 0;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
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
