import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageOutboxService } from '../src/application/message-outbox-service.js';

function memoryStorage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    key(index) { return [...values.keys()][index] ?? null; }
  };
}

test('outbox preserves FIFO when the head message fails and blocks later sends', async () => {
  const sent = [];
  const service = new MessageOutboxService({
    storage: memoryStorage(),
    getUserId: () => 'user-a',
    windowRef: { navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} },
    sendText: async body => {
      sent.push(body);
      if (body === 'first') throw Object.assign(new Error('temporary network failure'), { code: 'NETWORK_ERROR' });
      return { ok: true, value: { id: 'accepted' } };
    }
  });
  const first = service.enqueueText({ conversationId: 'chat-a', body: 'first', clientCreatedAt: 1234 });
  const second = service.enqueueText({ conversationId: 'chat-a', body: 'second', clientCreatedAt: 1234 });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(first.value.clientCreatedAt, 1234);
  assert.equal(second.value.clientCreatedAt, 1235);

  const result = await service.flush();
  assert.equal(result.ok, true);
  assert.deepEqual(sent, ['first']);
  const queued = service.list();
  assert.equal(queued.length, 2);
  assert.equal(queued[0].id, first.value.id);
  assert.equal(queued[0].status, 'failed');
  assert.equal(queued[1].id, second.value.id);
  assert.equal(queued[1].status, 'pending');
  service.dispose();
});

test('outbox retry timer is cleared on dispose and never flushes another account', async () => {
  const sent = [];
  let activeUser = 'user-a';
  const service = new MessageOutboxService({
    storage: memoryStorage(),
    getUserId: () => activeUser,
    windowRef: { navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} },
    sendText: async body => {
      sent.push(body);
      throw Object.assign(new Error('network timeout'), { code: 'TIMEOUT' });
    }
  });
  service.enqueueText({ conversationId: 'chat-a', body: 'pending' });
  await service.flush();
  activeUser = 'user-b';
  service.dispose();
  await new Promise(resolve => setTimeout(resolve, 2100));
  assert.deepEqual(sent, ['pending']);
});
