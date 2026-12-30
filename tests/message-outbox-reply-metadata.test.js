import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageOutboxService } from '../src/application/message-outbox-service.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    key: index => [...values.keys()][index] ?? null,
    get length() { return values.size; }
  };
}

test('offline outbox preserves reply and topic metadata through reconnection flush', async () => {
  let sent = null;
  const storage = memoryStorage();
  const outbox = new MessageOutboxService({
    storage,
    getUserId: () => 'user-1',
    windowRef: { navigator: { onLine: true } },
    sendText: async (body, options) => { sent = { body, options }; return { ok: true }; }
  });
  const queued = outbox.enqueueText({
    userId: 'user-1',
    conversationId: 'conversation-1',
    conversationType: 'group',
    conversationIsPrivate: false,
    body: 'Ответ из офлайна',
    replyToMessageId: 'message-parent',
    topicId: 'topic-7'
  });
  assert.equal(queued.ok, true);
  assert.equal(outbox.list()[0].replyToMessageId, 'message-parent');
  assert.equal(outbox.list()[0].topicId, 'topic-7');

  const flushed = await outbox.flush();
  assert.equal(flushed.ok, true);
  assert.equal(sent.body, 'Ответ из офлайна');
  assert.equal(sent.options.replyToMessageId, 'message-parent');
  assert.equal(sent.options.topicId, 'topic-7');
  assert.equal(sent.options.fromOutbox, true);
  assert.equal(outbox.list().length, 0);
  outbox.dispose();
});

test('outbox enqueue during an in-flight flush is preserved', async () => {
  const storage = memoryStorage();
  let releaseFirst;
  let enteredFirst;
  const firstEntered = new Promise(resolve => { enteredFirst = resolve; });
  const firstGate = new Promise(resolve => { releaseFirst = resolve; });
  const sent = [];
  const outbox = new MessageOutboxService({
    storage,
    getUserId: () => 'user-race',
    windowRef: { navigator: { onLine: true } },
    sendText: async body => {
      sent.push(body);
      if (body === 'first') { enteredFirst(); await firstGate; }
      return { ok: true };
    }
  });
  const secondTab = new MessageOutboxService({
    storage,
    getUserId: () => 'user-race',
    windowRef: { navigator: { onLine: false } },
    sendText: async () => ({ ok: true })
  });
  outbox.enqueueText({ conversationId: 'c1', body: 'first' });
  const flushing = outbox.flush();
  await firstEntered;
  const second = secondTab.enqueueText({ conversationId: 'c1', body: 'second' });
  assert.equal(second.ok, true);
  releaseFirst();
  const result = await flushing;
  assert.equal(result.ok, true);
  assert.deepEqual(sent, ['first']);
  assert.deepEqual(outbox.list().map(item => item.body), ['second']);
  outbox.dispose();
  secondTab.dispose();
});

test('Russian repository timeout is classified as a retryable network failure', async () => {
  const error = Object.assign(new Error('Истекло время ожидания сервера переписок.'), { code: 'TIMEOUT' });
  const { isNetworkLikeError } = await import('../src/domain/outbox.js');
  assert.equal(isNetworkLikeError(error), true);
});


test('separate tabs enqueue independent outbox records without replacing each other', () => {
  const storage = memoryStorage();
  const makeOutbox = () => new MessageOutboxService({
    storage,
    getUserId: () => 'shared-user',
    windowRef: { navigator: { onLine: false } },
    sendText: async () => ({ ok: true })
  });
  const firstTab = makeOutbox();
  const secondTab = makeOutbox();
  assert.equal(firstTab.enqueueText({ conversationId: 'c1', body: 'from tab one', clientCreatedAt: 100 }).ok, true);
  assert.equal(secondTab.enqueueText({ conversationId: 'c2', body: 'from tab two', clientCreatedAt: 200 }).ok, true);
  assert.deepEqual(firstTab.list().map(item => item.body), ['from tab one', 'from tab two']);
  assert.deepEqual(secondTab.list().map(item => item.body), ['from tab one', 'from tab two']);
});

test('legacy array queue is migrated to independent item records without losing messages', () => {
  const storage = memoryStorage();
  const legacy = [{
    id: 'legacy-item-1', userId: 'legacy-user', conversationId: 'c1',
    conversationType: 'direct', conversationIsPrivate: true, body: 'legacy message',
    replyToMessageId: null, topicId: null, clientMessageId: 'legacy-client-id',
    clientCreatedAt: 100, status: 'pending', attempts: 0, lastError: null
  }];
  storage.setItem('rim.outbox.v2.legacy-user', JSON.stringify(legacy));
  const outbox = new MessageOutboxService({
    storage,
    getUserId: () => 'legacy-user',
    windowRef: { navigator: { onLine: false } },
    sendText: async () => ({ ok: true })
  });
  assert.equal(outbox.list().length, 1);
  assert.equal(outbox.list()[0].body, 'legacy message');
  assert.equal(storage.getItem('rim.outbox.v2.legacy-user'), null);
  assert.ok([...Array(storage.length)].some((_, index) => storage.key(index)?.includes('.item.')));
});
