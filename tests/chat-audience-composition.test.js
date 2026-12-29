import test from 'node:test';
import assert from 'node:assert/strict';
import { bindChatAudience } from '../src/composition/chat-audience.js';

test('chat audience composition registers controllers, pins messages and disposes owned lifecycle state', async () => {
  const values = new Map();
  const cleanups = [];
  const notifications = [];
  const calls = [];
  const client = {
    from(table) {
      return {
        async upsert(payload, options) {
          calls.push({ table, payload, options });
          return { data: null, error: null };
        }
      };
    }
  };
  const windowRef = { activeConversation: { id: 'conversation-1', type: 'group' } };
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
    table: 'message_pins',
    payload: { user_id: 'user-1', conversation_id: 'conversation-1', message_id: 'message-1' },
    options: { onConflict: 'user_id,message_id' }
  }]);
  assert.match(notifications[notifications.length - 1], /добавлено в закреплённые/);

  assert.deepEqual(await windowRef.pinMessage(''), { ok: false });
  assert.equal(calls.length, 1);
  assert.equal(cleanups.length, 2);
  for (const cleanup of cleanups) cleanup();
  assert.equal(windowRef.__RIM_PINNED_MESSAGES_OWNED, false);
});
