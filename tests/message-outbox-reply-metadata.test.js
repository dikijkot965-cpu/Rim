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
