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
