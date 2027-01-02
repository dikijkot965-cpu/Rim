import test from 'node:test';
import assert from 'node:assert/strict';
import { bindChatAudience } from '../src/composition/chat-audience.js';

test('chat audience composition registers controllers, pins messages and disposes owned lifecycle state', async () => {
  const values = new Map();
  const cleanups = [];
  const notifications = [];
  const calls = [];
  const deleteCalls = [];
  const client = {
    from(table) {
      const query = {
        select() { return query; },
        eq() { return query; },
        order() { return query; },
        limit() { return query; },
        maybeSingle: async () => ({ data: null, error: null }),
        delete() {
          return {
            eq(column, value) { deleteCalls.push({ column, value }); return this; },
            then(resolve, reject) { return Promise.resolve({ data: null, error: null }).then(resolve, reject); }
          };
        },
        then(resolve, reject) { return Promise.resolve({ data: null, error: null }).then(resolve, reject); },
        async upsert(payload, options) {
          calls.push({ operation: 'upsert', table, payload, options });
          return { data: null, error: null };
        }
      };
      return query;
    }
  };
  const previousOpenChatInfo = () => 'previous';
  const windowRef = {
    activeConversation: { id: 'conversation-1', type: 'group' },
    openChatInfo: previousOpenChatInfo,
    __RIM_PINNED_MESSAGES_OWNED: false
  };
  const binding = bindChatAudience({
    client,
    getUser: () => ({ id: 'user-1' }),
    notify: message => notifications.push(message),
    logger: { info: () => undefined, warn: () => undefined },
    container: { value: (key, value) => values.set(key, value) },
    lifecycle: { add: cleanup => cleanups.push(cleanup) },
    windowRef
  });

  assert.equal(values.get('chatInfo'), binding.chatInfo);
  assert.equal(values.get('pinnedMessages'), binding.pinnedMessages);
  assert.equal(windowRef.__RIM_PINNED_MESSAGES_OWNED, true);
  assert.deepEqual(await windowRef.pinMessage('message-1'), { ok: true });
  assert.deepEqual(calls, [{
    operation: 'upsert',
    table: 'message_pins',
    payload: { user_id: 'user-1', conversation_id: 'conversation-1', message_id: 'message-1' },
    options: { onConflict: 'user_id,message_id' }
  }]);
  assert.match(notifications[notifications.length - 1], /добавлено в закреплённые/);

  assert.deepEqual(await windowRef.pinMessage(''), { ok: false });
  assert.equal(calls.length, 1);
  assert.deepEqual(await windowRef.unpinMessage('message-1'), { ok: true });
  assert.equal(calls.length, 1);
  assert.deepEqual(deleteCalls, [
    { column: 'user_id', value: 'user-1' },
    { column: 'conversation_id', value: 'conversation-1' },
    { column: 'message_id', value: 'message-1' }
  ]);
  assert.deepEqual(calls[0], {
    operation: 'upsert',
    table: 'message_pins',
    payload: { user_id: 'user-1', conversation_id: 'conversation-1', message_id: 'message-1' },
    options: { onConflict: 'user_id,message_id' }
  });
  assert.equal(cleanups.length, 1);
  for (const cleanup of cleanups) cleanup();
  assert.equal(windowRef.__RIM_PINNED_MESSAGES_OWNED, false);
  assert.equal(windowRef.openChatInfo, previousOpenChatInfo);
  assert.equal(Object.hasOwn(windowRef, 'unpinMessage'), false);
  assert.equal(Object.hasOwn(windowRef, 'openPinnedMessages'), false);
});
