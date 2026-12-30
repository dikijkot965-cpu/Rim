import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { E2EMessageOutboxService } from '../src/application/e2e-message-outbox-service.js';

test('E2E outbox queues and flushes using the stable encrypted message ID and expected scope epoch', async () => {
  const rows = [];
  const sent = [];
  const states = [];
  const store = {
    async putPendingOutgoing(row) { rows.push({ ...row, deliveryState: 'pending' }); return rows.at(-1); },
    async listPendingOutgoing() { return rows.filter(row => row.deliveryState === 'pending'); },
    async updateOutgoingDeliveryState(id, state) { states.push({ id, state }); const row = rows.find(item => item.messageId === id); if (row) row.deliveryState = state; return true; }
  };
  const windowRef = { crypto: webcrypto, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} };
  const service = new E2EMessageOutboxService({ store, getUser: () => ({ id: 'user-a' }), windowRef, sendText: async (body, options) => { sent.push({ body, options }); return { ok: true, value: { id: 'accepted' } }; } });
  const queued = await service.enqueueText({ conversationId: 'direct-1', body: 'secret while offline', scopeType: 'direct', scopeEpoch: 8, clientCreatedAt: 1234 });
  assert.equal(queued.ok, true);
  assert.equal(rows[0].deliveryState, 'pending');
  assert.equal(rows[0].timestamp, 1234);
  const flushed = await service.flush();
  assert.equal(flushed.ok, true);
  assert.equal(flushed.value.sent, 1);
  assert.equal(sent[0].body, 'secret while offline');
  assert.equal(sent[0].options.expectedE2E, true);
  assert.equal(sent[0].options.expectedScopeEpoch, 8);
  assert.equal(sent[0].options.outboxId, rows[0].clientMessageId);
  assert.deepEqual(states, [{ id: rows[0].messageId, state: 'sent' }]);
  service.dispose();
});

test('E2E outbox never flushes while offline and remains account-bound', async () => {
  const rows = [];
  let currentUser = 'user-a';
  let sends = 0;
  const store = {
    async putPendingOutgoing(row) { rows.push({ ...row, deliveryState: 'pending' }); return rows.at(-1); },
    async listPendingOutgoing() { return rows.filter(row => row.deliveryState === 'pending'); },
    async updateOutgoingDeliveryState() { throw new Error('must not mark another account'); }
  };
  const windowRef = { crypto: webcrypto, navigator: { onLine: false }, addEventListener() {}, removeEventListener() {} };
  const service = new E2EMessageOutboxService({ store, getUser: () => ({ id: currentUser }), windowRef, sendText: async () => { sends++; return { ok: true }; } });
  const queued = await service.enqueueText({ conversationId: 'direct-1', body: 'secret', scopeType: 'direct', scopeEpoch: 3 });
  assert.equal(queued.ok, true);
  assert.equal((await service.flush()).value.offline, true);
  assert.equal(sends, 0);
  windowRef.navigator.onLine = true;
  service.sendText = async () => { sends++; currentUser = 'user-b'; return { ok: true }; };
  const result = await service.flush();
  assert.equal(result.ok, false);
  assert.equal(sends, 1);
  service.dispose();
});


test('E2E outbox binds auth listeners idempotently and flushes restored sessions', async () => {
  const rows = [{ messageId: 'user-a:q1', clientMessageId: 'q1', conversationId: 'direct-1', body: 'queued', scopeType: 'direct', scopeEpoch: 1, deliveryState: 'pending' }];
  let currentUser = 'user-a';
  let sends = 0;
  let callback = null;
  let unsubscribed = 0;
  const store = {
    async listPendingOutgoing() { return rows.filter(row => row.deliveryState === 'pending'); },
    async updateOutgoingDeliveryState(id, state) { const row = rows.find(item => item.messageId === id); if (row) row.deliveryState = state; return true; }
  };
  const auth = { onAuthStateChange(fn) { callback = fn; return { data: { subscription: { unsubscribe() { unsubscribed++; } } } }; } };
  const windowRef = { crypto: webcrypto, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} };
  const service = new E2EMessageOutboxService({ store, getUser: () => ({ id: currentUser }), windowRef, sendText: async () => { sends++; return { ok: true }; } });
  assert.equal(service.bindAuthListener(auth), true);
  assert.equal(service.bindAuthListener(auth), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sends, 1);
  rows[0].deliveryState = 'pending';
  callback('SIGNED_IN', { user: { id: 'user-a' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sends, 2);
  service.dispose();
  assert.equal(unsubscribed, 1);
});


test('E2E outbox flushes after relay reconnect even when browser remains online', async () => {
  const rows = [{ messageId: 'user-a:relay-1', clientMessageId: 'relay-1', conversationId: 'direct-1', body: 'relay retry', scopeType: 'direct', scopeEpoch: 4, deliveryState: 'pending' }];
  let callback = null;
  let sends = 0;
  const store = {
    async listPendingOutgoing() { return rows.filter(row => row.deliveryState === 'pending'); },
    async updateOutgoingDeliveryState(id, state) { const row = rows.find(item => item.messageId === id); if (row) row.deliveryState = state; return true; }
  };
  const relay = { subscribeRelayConnectionState(fn) { callback = fn; return () => { callback = null; }; } };
  const windowRef = { crypto: webcrypto, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} };
  const service = new E2EMessageOutboxService({ store, getUser: () => ({ id: 'user-a' }), windowRef, sendText: async () => { sends++; return { ok: true }; } });
  assert.equal(service.bindRelayListener(relay), true);
  callback({ state: 'reconnecting' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sends, 0);
  callback({ state: 'connected' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sends, 1);
  assert.equal(rows[0].deliveryState, 'sent');
  service.dispose();
});

test('E2E outbox marks permanent failures and permits an explicit retry', async () => {
  const rows = [];
  let attempt = 0;
  const store = {
    async putPendingOutgoing(row) { rows.push({ ...row, deliveryState: 'pending' }); return rows.at(-1); },
    async listPendingOutgoing() { return rows.filter(row => row.deliveryState === 'pending'); },
    async updateOutgoingDeliveryState(id, state, options = {}) {
      const row = rows.find(item => item.messageId === id);
      if (!row || (options.expectedCurrentState && row.deliveryState !== options.expectedCurrentState)) return false;
      row.deliveryState = state;
      row.lastDeliveryError = options.lastError || null;
      return true;
    }
  };
  const windowRef = { crypto: webcrypto, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} };
  const service = new E2EMessageOutboxService({
    store, getUser: () => ({ id: 'user-a' }), windowRef,
    sendText: async () => (++attempt === 1 ? { ok: false, error: new Error('scope epoch changed') } : { ok: true })
  });
  const queued = await service.enqueueText({ conversationId: 'direct-1', body: 'secret retry', scopeType: 'direct', scopeEpoch: 5 });
  const first = await service.flush();
  assert.equal(queued.ok, true);
  assert.equal(first.ok, true);
  assert.equal(rows[0].deliveryState, 'failed');
  assert.match(rows[0].lastDeliveryError, /scope epoch changed/);
  const retry = await service.retry(rows[0].messageId);
  assert.equal(retry.ok, true);
  assert.equal(rows[0].deliveryState, 'sent');
  service.dispose();
});


test('E2E outbox returns a typed error for an unconvertible scope epoch', async () => {
  const service = new E2EMessageOutboxService({
    store: {
      async putPendingOutgoing() { throw new Error('must not persist an invalid scope'); },
      async listPendingOutgoing() { return []; },
      async updateOutgoingDeliveryState() { return false; }
    },
    getUser: () => ({ id: 'user-a' }),
    windowRef: { crypto: webcrypto, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} }
  });
  const result = await service.enqueueText({
    conversationId: 'direct-1',
    body: 'secret',
    scopeType: 'direct',
    scopeEpoch: { valueOf() { throw new Error('invalid epoch'); } }
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /invalid epoch/);
  service.dispose();
});


test('E2E outbox fails explicitly when encrypted local storage is unavailable', async () => {
  const service = new E2EMessageOutboxService({
    store: null,
    getUser: () => ({ id: 'user-a' }),
    windowRef: { crypto: webcrypto, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} }
  });
  const flushed = await service.flush();
  const retried = await service.retry('message-1');
  const queued = await service.enqueueText({ conversationId: 'direct-1', body: 'secret', scopeType: 'direct', scopeEpoch: 1 });
  assert.equal(flushed.ok, false);
  assert.equal(retried.ok, false);
  assert.equal(queued.ok, false);
  assert.match(flushed.error.message, /локальное хранилище E2E недоступно/);
  service.dispose();
});
