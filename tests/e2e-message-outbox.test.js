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
  const queued = await service.enqueueText({ conversationId: 'direct-1', body: 'secret while offline', scopeType: 'direct', scopeEpoch: 8 });
  assert.equal(queued.ok, true);
  assert.equal(rows[0].deliveryState, 'pending');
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
