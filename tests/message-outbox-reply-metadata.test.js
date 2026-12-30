import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageOutboxService } from '../src/application/message-outbox-service.js';

function memoryStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value))
  };
}

test('offline outbox preserves reply and topic metadata through reconnection flush', async () => {
  let sent = null;
  const outbox = new MessageOutboxService({
    storage: memoryStorage(),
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
  outbox.enqueueText({ conversationId: 'c1', body: 'first' });
  const flushing = outbox.flush();
  await firstEntered;
  const second = outbox.enqueueText({ conversationId: 'c1', body: 'second' });
  assert.equal(second.ok, true);
  releaseFirst();
  const result = await flushing;
  assert.equal(result.ok, true);
  assert.deepEqual(sent, ['first']);
  assert.deepEqual(outbox.list().map(item => item.body), ['second']);
  outbox.dispose();
});

test('Russian repository timeout is classified as a retryable network failure', async () => {
  const error = Object.assign(new Error('Истекло время ожидания сервера переписок.'), { code: 'TIMEOUT' });
  const { isNetworkLikeError } = await import('../src/domain/outbox.js');
  assert.equal(isNetworkLikeError(error), true);
});
