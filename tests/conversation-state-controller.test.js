import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationStateController, compareConversations, messagePreview } from '../src/application/conversation-state-controller.js';
import { Ok } from '../src/core/result.js';

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('conversation activity ordering prefers last message time over conversation creation', () => {
  const rows = [
    { id: 'old', created_at: '2026-01-01T00:00:00Z' },
    { id: 'active', created_at: '2026-01-02T00:00:00Z', last_message_at: '2026-02-01T00:00:00Z' },
    { id: 'realtime', created_at: '2025-01-01T00:00:00Z', _rimLastMessageAt: '2026-03-01T00:00:00Z' }
  ];
  rows.sort(compareConversations);
  assert.deepEqual(rows.map(row => row.id), ['realtime', 'active', 'old']);
});

test('message preview normalizes text and labels common attachment types', () => {
  assert.equal(messagePreview({ body: '  Привет\n   мир  ' }), 'Привет мир');
  assert.equal(messagePreview({ image_path: 'a.webp' }), 'Фото');
  assert.equal(messagePreview({ attachment_path: 'a.pdf', attachment_name: 'Документ.pdf' }), 'Файл: Документ.pdf');
  assert.equal(messagePreview({ sticker_id: 's1' }), 'Стикер');
});

test('unread counters read cursors once and count conversations with bounded concurrency', async () => {
  const chats = Array.from({ length: 13 }, (_, index) => ({ id: `c${index}`, type: 'group', created_at: `2026-01-${String(index + 1).padStart(2, '0')}T00:00:00Z` }));
  let active = 0;
  let peak = 0;
  let readStateCalls = 0;
  const repository = {
    async getReadStates(ids, userId) {
      readStateCalls++;
      assert.equal(userId, 'me');
      assert.equal(ids.length, 13);
      return Ok([{ conversation_id: 'c0', last_read_at: '2026-01-01T00:00:00Z' }]);
    },
    async countUnreadMessages(id, userId, lastReadAt) {
      active++;
      peak = Math.max(peak, active);
      await wait(2);
      active--;
      assert.equal(userId, 'me');
      if (id === 'c0') assert.equal(lastReadAt, '2026-01-01T00:00:00Z');
      return Ok(Number(id.slice(1)));
    }
  };
  const controller = new ConversationStateController({
    repository, client: {}, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }, maxConcurrentCounts: 4
  });
  await controller.refreshUnread();
  assert.equal(readStateCalls, 1);
  assert.equal(peak, 4);
  assert.deepEqual(chats.map(chat => chat._rimUnreadCount), Array.from({ length: 13 }, (_, index) => index));
});

test('unread refresh ignores stale completion after a newer refresh', async () => {
  const chats = [{ id: 'c1' }];
  let releaseFirst;
  let calls = 0;
  const repository = {
    async getReadStates() { return Ok([]); },
    async countUnreadMessages() {
      calls++;
      if (calls === 1) await new Promise(resolve => { releaseFirst = resolve; });
      return Ok(calls === 1 ? 99 : 2);
    }
  };
  const controller = new ConversationStateController({
    repository, client: {}, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  const first = controller.refreshUnread();
  await wait(0);
  await controller.refreshUnread();
  releaseFirst();
  await first;
  assert.equal(chats[0]._rimUnreadCount, 2);
});

test('mark read stores the latest loaded message timestamp, not the current wall clock', async () => {
  const writes = [];
  const controller = new ConversationStateController({
    repository: { async markRead(payload) { writes.push(payload); return Ok(true); } },
    client: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    getActiveConversation: () => ({ id: 'c1' }),
    getMessages: () => [
      { id: 'm2', created_at: '2026-11-14T10:02:00Z' },
      { id: 'm1', created_at: '2026-11-14T10:01:00Z' }
    ], renderList() {}, logger: { warn() {} }
  });
  assert.equal(await controller.markActiveConversationRead(), true);
  assert.deepEqual(writes[0], {
    user_id: 'me', conversation_id: 'c1', last_read_message_id: 'm2', last_read_at: '2026-11-14T10:02:00Z'
  });
});

test('partial activity hydration does not mark untouched chat previews as resolved', async () => {
  const chats = [
    { id: 'c1', type: 'direct' },
    { id: 'c2', type: 'direct', _rimLastMessagePreview: 'keep this visible' }
  ];
  const client = {
    from(table) {
      if (table === 'chat_messages') return {
        select() { return this; }, in() { return this; }, order() { return this; },
        limit: async () => ({ data: [], error: null })
      };
      return { select() { return this; }, neq() { return this; }, in: async () => ({ data: [], error: null }) };
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity(['c1']);
  assert.equal(chats[0]._rimLastMessagePreviewResolved, true);
  assert.equal(chats[1]._rimLastMessagePreviewResolved, undefined);
  assert.equal(chats[1]._rimLastMessagePreview, 'keep this visible');
});

test('secret chat preview hydrates only from this device local decrypted E2E store', async () => {
  const chats = [{ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required',
    other_profile: { username: 'secret_peer' }, last_message_preview: 'must never be used' }];
  const calls = [];
  const controller = new ConversationStateController({
    repository: {}, client: {},
    getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getE2EMessageStore: () => ({
      async getConversation(id, options) {
        calls.push({ id, options });
        return [{ messageId: 'local-9', conversationId: id, body: 'Локально расшифрованное сообщение',
          senderId: 'me', direction: 'outgoing', deliveryState: 'sent', timestamp: 1798118400000 }];
      }
    }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, 'secret-1');
  assert.equal(calls[0].options.expectedUserId, 'me');
  assert.equal(chats[0]._rimLastMessagePreview, 'Локально расшифрованное сообщение');
  assert.equal(chats[0]._rimLastMessageSenderId, 'me');
  assert.equal(chats[0]._rimLastMessageDeliveryState, 'sent');
  assert.equal(chats[0]._rimLastMessagePreviewResolved, true);
});

test('decrypted E2E realtime events update only the matching secret conversation projection', () => {
  const chats = [
    { id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' },
    { id: 'normal-1', type: 'direct' }
  ];
  let renders = 0;
  const controller = new ConversationStateController({
    repository: {}, client: {}, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() { renders++; }, logger: { warn() {} }
  });
  assert.equal(controller.noteE2EMessage({
    conversationId: 'secret-1', messageId: 'm1', senderId: 'me',
    body: 'Новое зашифрованное сообщение', deliveryState: 'sent', timestamp: 1798118400000
  }), true);
  assert.equal(chats[0]._rimLastMessagePreview, 'Новое зашифрованное сообщение');
  assert.equal(chats[0]._rimLastMessageDeliveryState, 'sent');
  assert.equal(chats[1]._rimLastMessagePreview, undefined);
  assert.equal(renders, 1);
});

test('incoming message updates preview, activity order and unread count only for inactive chats', async () => {
  const chats = [{ id: 'a', created_at: '2026-01-01T00:00:00Z' }, { id: 'b', created_at: '2026-01-02T00:00:00Z' }];
  let renders = 0;
  const controller = new ConversationStateController({
    repository: {}, client: {}, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => ({ id: 'a' }), getMessages: () => [], renderList() { renders++; }, logger: { warn() {} }
  });
  await controller.applyMessageEvent({ eventType: 'INSERT', new: { id: 'm1', conversation_id: 'a', sender_id: 'peer', body: 'В открытом чате', created_at: '2026-11-14T11:00:00Z' } });
  assert.equal(chats[0]._rimUnreadCount, undefined);
  assert.equal(chats[0]._rimLastMessagePreview, 'В открытом чате');
  assert.equal(chats[0]._rimLastMessageId, 'm1');
  assert.equal(chats[0].id, 'a');
  await controller.applyMessageEvent({ eventType: 'INSERT', new: { id: 'm2', conversation_id: 'b', sender_id: 'peer', body: 'Новое', created_at: '2026-11-14T12:00:00Z' } });
  assert.equal(chats[0].id, 'b');
  assert.equal(chats[0]._rimUnreadCount, 1);
  assert.equal(renders, 2);
});

test('repeated render passes do not write the same read cursor more than once', async () => {
  const writes = [];
  const controller = new ConversationStateController({
    repository: { async markRead(payload) { writes.push(payload); return Ok(true); } },
    client: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    getActiveConversation: () => ({ id: 'c1' }),
    getMessages: () => [{ id: 'm1', created_at: '2026-11-14T11:00:00Z' }],
    renderList() {}, logger: { warn() {} }
  });
  await controller.markActiveConversationRead();
  await controller.markActiveConversationRead();
  assert.equal(writes.length, 1);
});

test('hydrateActivity excludes channel entities and updates only eligible conversations', async () => {
  const chats = [
    { id: 'group-1', type: 'group' },
    { id: 'channel-1', type: 'channel' },
    { id: 'channel-2', _rimEntityKind: 'channel' },
    { id: 'direct-1', type: 'direct' }
  ];
  let requestedIds = null;
  let queriedTable = null;
  const requestedOrderColumns = [];
  const client = {
    from(table) {
      queriedTable = table;
      return {
        select() { return this; },
        in(column, ids) {
          assert.equal(column, 'conversation_id');
          requestedIds = ids;
          return this;
        },
        order(column, options) {
          requestedOrderColumns.push(column);
          assert.deepEqual(options, { ascending: false });
          return this;
        },
        async limit(count) {
          assert.equal(count, 100);
          return {
            data: [
              { id: 'm-group', conversation_id: 'group-1', body: 'Группа', created_at: '2026-12-01T10:00:00Z' },
              { id: 'm-direct', conversation_id: 'direct-1', body: 'Личное', created_at: '2026-12-01T11:00:00Z' }
            ],
            error: null
          };
        }
      };
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats,
    getUser: () => ({ id: 'me' }), getActiveConversation: () => null,
    getMessages: () => [], renderList() {}, logger: { warn() {} }
  });

  await controller.hydrateActivity(['group-1', 'channel-1', 'channel-2', 'direct-1']);

  assert.equal(queriedTable, 'chat_messages');
  assert.deepEqual(requestedIds, ['group-1', 'direct-1']);
  assert.deepEqual(requestedOrderColumns, ['created_at', 'id']);
  const chatsById = new Map(chats.map(chat => [chat.id, chat]));
  assert.equal(chatsById.get('group-1')._rimLastMessageId, 'm-group');
  assert.equal(chatsById.get('channel-1')._rimLastMessageId, undefined);
  assert.equal(chatsById.get('channel-2')._rimLastMessageId, undefined);
  assert.equal(chatsById.get('direct-1')._rimLastMessageId, 'm-direct');
});

test('unread refresh does not cancel an in-flight activity hydration', async () => {
  const chats = [{ id: 'group-1', type: 'group' }];
  let releaseActivity;
  let activityRequested = false;
  const client = {
    from() {
      return {
        select() { return this; },
        in() { return this; },
        order() { return this; },
        limit() {
          activityRequested = true;
          return new Promise(resolve => {
            releaseActivity = () => resolve({
              data: [{ id: 'm1', conversation_id: 'group-1', body: 'Новое сообщение', created_at: '2026-12-01T12:00:00Z' }],
              error: null
            });
          });
        }
      };
    }
  };
  const controller = new ConversationStateController({
    repository: {
      async getReadStates() { return Ok([]); },
      async countUnreadMessages() { return Ok(0); }
    },
    client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [],
    renderList() {}, logger: { warn() {} }
  });

  const activity = controller.hydrateActivity();
  await wait(0);
  assert.equal(activityRequested, true);
  await controller.refreshUnread();
  releaseActivity();
  await activity;

  assert.equal(chats[0]._rimLastMessageId, 'm1');
  assert.equal(chats[0]._rimLastMessagePreview, 'Новое сообщение');
});



test('stale activity hydration and realtime inserts cannot regress persisted ordering', async () => {
  const chats = [{
    id: 'group-1',
    type: 'group',
    created_at: '2026-12-01T00:00:00Z',
    last_message_at: '2026-12-10T12:00:00Z',
    _rimLastMessageAt: '2026-12-10T12:00:00Z',
    _rimLastMessageId: 'newer-message',
    _rimLastMessagePreview: 'Новый текст'
  }];
  const client = {
    from() {
      return {
        select() { return this; },
        in() { return this; },
        order() { return this; },
        async limit() {
          return {
            data: [{ id: 'older-message', conversation_id: 'group-1', body: 'Старый текст', created_at: '2026-12-09T12:00:00Z' }],
            error: null
          };
        }
      };
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });

  await controller.hydrateActivity();
  assert.equal(chats[0]._rimLastMessageAt, '2026-12-10T12:00:00Z');
  assert.equal(chats[0]._rimLastMessageId, 'newer-message');
  assert.equal(chats[0]._rimLastMessagePreview, 'Новый текст');

  await controller.applyMessageEvent({
    eventType: 'INSERT',
    new: {
      id: 'late-arriving-old-message', conversation_id: 'group-1', sender_id: 'peer',
      body: 'Поздно доставленное старое сообщение', created_at: '2026-12-08T12:00:00Z'
    }
  });
  assert.equal(chats[0]._rimLastMessageAt, '2026-12-10T12:00:00Z');
  assert.equal(chats[0]._rimLastMessageId, 'newer-message');
  assert.equal(chats[0]._rimLastMessagePreview, 'Новый текст');
});


test('activity hydration enriches previews without reordering persisted conversation activity', async () => {
  const chats = [
    { id: 'older', type: 'direct', last_message_at: '2026-12-01T10:00:00Z' },
    { id: 'newer', type: 'direct', last_message_at: '2026-12-02T10:00:00Z' }
  ];
  const originalOrder = chats.map(chat => chat.id);
  const client = {
    from() {
      return {
        select() { return this; },
        in() { return this; },
        order() { return this; },
        async limit() {
          return {
            data: [{ id: 'm1', conversation_id: 'older', body: 'Preview hydrated', created_at: '2026-12-03T10:00:00Z' }],
            error: null
          };
        }
      };
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });

  await controller.hydrateActivity();

  assert.deepEqual(chats.map(chat => chat.id), originalOrder);
  assert.equal(chats[0]._rimLastMessageAt, undefined);
  assert.equal(chats[0].last_message_at, '2026-12-01T10:00:00Z');
  assert.equal(chats[0]._rimLastMessageCreatedAt, '2026-12-03T10:00:00Z');
  assert.equal(chats[0]._rimLastMessagePreview, 'Preview hydrated');
});


test('activity hydration batches all chats and deterministically selects the newest message', async () => {
  const chats = Array.from({ length: 205 }, (_, i) => ({ id: 'c' + i, created_at: '2026-01-01T00:00:00Z' }));
  const batches = [];
  let renders = 0;
  const client = {
    from(table) {
      assert.equal(table, 'chat_messages');
      const state = { ids: [], orders: [] };
      const q = {
        select() { return this; },
        in(_column, ids) { state.ids = ids; return this; },
        order(column, options) { state.orders.push([column, options]); return this; },
        limit() { return this; },
        then(resolve) {
          batches.push(state);
          const data = state.ids.includes('c204')
            ? [
                { id: 'm-z', conversation_id: 'c204', sender_id: 'peer', body: 'newest tie', created_at: '2026-12-20T10:00:00Z' },
                { id: 'm-a', conversation_id: 'c204', sender_id: 'peer', body: 'older tie', created_at: '2026-12-20T10:00:00Z' }
              ]
            : [];
          return Promise.resolve({ data, error: null }).then(resolve);
        }
      };
      return q;
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() { renders++; }, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.equal(batches.length, 2);
  assert.deepEqual(batches.map(batch => batch.ids.length), [200, 5]);
  assert.deepEqual(batches[0].orders.map(row => row[0]), ['created_at', 'id']);
  assert.equal(chats[204]._rimLastMessageId, 'm-z');
  assert.equal(chats[204]._rimLastMessagePreview, 'newest tie');
  assert.equal(renders, 1);
});


test('direct-chat activity hydration records peer read state for sidebar ticks', async () => {
  const chats = [{ id: 'dm-1', type: 'direct', last_message_at: '2026-12-20T09:00:00Z' }];
  const tables = [];
  const client = {
    from(table) {
      tables.push(table);
      if (table === 'chat_messages') {
        const query = {
          select() { return query; },
          in() { return query; },
          order() { return query; },
          limit() {
            return Promise.resolve({
              data: [{
                id: 'outgoing-1', conversation_id: 'dm-1', sender_id: 'me',
                body: 'Последнее сообщение', created_at: '2026-12-20T10:00:00Z'
              }],
              error: null
            });
          }
        };
        return query;
      }
      if (table === 'conversation_read_state') {
        const query = {
          select() { return query; },
          neq(column, value) { assert.equal(column, 'user_id'); assert.equal(value, 'me'); return query; },
          in(column, ids) {
            assert.equal(column, 'conversation_id');
            assert.deepEqual(ids, ['dm-1']);
            return Promise.resolve({
              data: [{ conversation_id: 'dm-1', last_read_at: '2026-12-20T10:01:00Z' }],
              error: null
            });
          }
        };
        return query;
      }
      throw new Error('unexpected table ' + table);
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.deepEqual(tables, ['chat_messages', 'conversation_read_state']);
  assert.equal(chats[0]._rimLastMessageSenderId, 'me');
  assert.equal(chats[0]._rimLastMessageRead, true);
  assert.equal(chats[0]._rimLastMessagePreview, 'Последнее сообщение');
});


test('saturated activity batch resolves a quiet chat omitted by a busy conversation', async () => {
  const chats = [
    { id: 'busy', type: 'group', last_message_at: '2026-12-01T00:00:00Z' },
    { id: 'quiet', type: 'group', last_message_at: '2026-11-01T00:00:00Z' }
  ];
  let fallbackCalls = 0;
  const client = {
    from(table) {
      assert.equal(table, 'chat_messages');
      const query = {
        select() { return query; },
        in() { return query; },
        order() { return query; },
        limit(value) {
          assert.equal(value, 100);
          return Promise.resolve({
            data: Array.from({ length: 100 }, (_, index) => ({
              id: 'busy-' + index, conversation_id: 'busy', sender_id: 'peer',
              body: 'Busy message ' + index, created_at: new Date(Date.parse('2026-12-20T10:00:00Z') - index * 1000).toISOString()
            })),
            error: null
          });
        }
      };
      return query;
    }
  };
  const controller = new ConversationStateController({
    repository: {
      async getLatestMessage(id) {
        fallbackCalls++;
        assert.equal(id, 'quiet');
        return Ok({
          id: 'quiet-latest', conversation_id: 'quiet', sender_id: 'peer',
          body: 'Quiet conversation latest', created_at: '2026-12-19T10:00:00Z'
        });
      }
    },
    client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.equal(fallbackCalls, 1);
  assert.equal(chats[1]._rimLastMessageId, 'quiet-latest');
  assert.equal(chats[1]._rimLastMessagePreview, 'Quiet conversation latest');
});


test('peer read-state realtime events refresh direct-chat preview ticks', async () => {
  const handlers = [];
  const client = {
    channel(name) {
      const entry = { name, filter: null, handler: null };
      handlers.push(entry);
      return {
        on(_type, filter, handler) { entry.filter = filter; entry.handler = handler; return this; },
        subscribe() { return this; }
      };
    },
    async removeChannel() {}
  };
  const chats = [{ id: 'dm-1', type: 'direct' }];
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  const calls = [];
  controller.refreshUnread = ids => { calls.push(['unread', ids]); return Promise.resolve(); };
  controller.hydrateActivity = ids => { calls.push(['hydrate', ids]); return Promise.resolve(); };
  await controller.startRealtime();
  const readSubscription = handlers.find(entry => entry.filter?.table === 'conversation_read_state');
  assert.ok(readSubscription);
  assert.equal(readSubscription.filter.filter, undefined, 'peer read rows must not be excluded by a user_id filter');
  readSubscription.handler({ new: { conversation_id: 'dm-1', user_id: 'peer', last_read_at: '2026-12-20T10:00:00Z' } });
  assert.deepEqual(calls, [['hydrate', ['dm-1']]]);
  calls.length = 0;
  readSubscription.handler({ new: { conversation_id: 'dm-1', user_id: 'me', last_read_at: '2026-12-20T10:00:00Z' } });
  assert.deepEqual(calls, [['unread', ['dm-1']], ['hydrate', ['dm-1']]]);
  await controller.stopRealtime();
});


test('activity hydration does not query peer read cursors when receipts are disabled', async () => {
  const tables = [];
  const client = {
    from(table) {
      tables.push(table);
      const query = {
        select() { return query; }, in() { return query; }, order() { return query; },
        limit() {
          return Promise.resolve({
            data: [{ id: 'm1', conversation_id: 'dm-1', sender_id: 'me', body: 'preview', created_at: '2026-12-20T10:00:00Z' }],
            error: null
          });
        }
      };
      return query;
    }
  };
  const chats = [{ id: 'dm-1', type: 'direct' }];
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getPreferences: () => ({ showRead: false }), getActiveConversation: () => null,
    getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.deepEqual(tables, ['chat_messages']);
  assert.equal(chats[0]._rimLastMessageRead, false);
});


test('legacy preview hydration never queries device-local E2E conversations', async () => {
  let queried = false;
  const controller = new ConversationStateController({
    repository: {}, client: { from() { queried = true; throw new Error('must not query'); } },
    getConversations: () => [{ id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required' }],
    getUser: () => ({ id: 'me' }), getActiveConversation: () => null,
    getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.equal(queried, false);
});


test('legacy Realtime messages cannot overwrite device-local E2E previews', async () => {
  const secret = {
    id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required',
    _rimLastMessagePreview: 'Локальный расшифрованный текст',
    _rimLastMessageId: 'local-1'
  };
  let renders = 0;
  const controller = new ConversationStateController({
    repository: { async getLatestMessage() { throw new Error('must not fetch legacy history'); } },
    client: {}, getConversations: () => [secret], getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null, getMessages: () => [], renderList() { renders++; }, logger: { warn() {} }
  });
  await controller.applyMessageEvent({
    eventType: 'INSERT',
    new: {
      id: 'server-1', conversation_id: 'secret-1', sender_id: 'peer',
      body: 'legacy plaintext must not replace E2E preview', created_at: '2026-12-20T10:00:00Z'
    }
  }, 'me');
  assert.equal(secret._rimLastMessagePreview, 'Локальный расшифрованный текст');
  assert.equal(secret._rimLastMessageId, 'local-1');
  assert.equal(renders, 0);
});


test('legacy unread and read-cursor writes exclude device-local E2E conversations', async () => {
  const chats = [
    { id: 'plain', type: 'direct' },
    { id: 'secret', type: 'direct', is_secret: true, e2e_mode: 'required' }
  ];
  const counted = [];
  let readStateIds = [];
  const controller = new ConversationStateController({
    repository: {
      async getReadStates(ids) { readStateIds = ids; return Ok([]); },
      async countUnreadMessages(id) { counted.push(id); return Ok(1); },
      async markRead() { throw new Error('E2E read state must stay local'); }
    },
    client: {}, getConversations: () => chats, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => chats[1],
    getMessages: () => [{ id: 'local-e2e-id', created_at: '2026-12-22T10:00:00Z' }],
    renderList() {}, logger: { warn() {} }
  });
  await controller.refreshUnread();
  assert.deepEqual(readStateIds, ['plain']);
  assert.deepEqual(counted, ['plain']);
  assert.equal(await controller.markActiveConversationRead(), false);
});


test('activity hydration runs independent 200-conversation pages concurrently with a bounded worker pool', async () => {
  const chats = Array.from({ length: 401 }, (_, index) => ({ id: `chat-${index}`, type: 'group' }));
  let active = 0;
  let peak = 0;
  let requests = 0;
  const client = {
    from(table) {
      assert.equal(table, 'chat_messages');
      return {
        select() { return this; },
        in() { return this; },
        order() { return this; },
        async limit() {
          requests += 1;
          active += 1;
          peak = Math.max(peak, active);
          await wait(5);
          active -= 1;
          return { data: [], error: null };
        }
      };
    }
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => chats,
    getUser: () => ({ id: 'me' }), getActiveConversation: () => null,
    getMessages: () => [], renderList() {}, logger: { warn() {} }
  });
  await controller.hydrateActivity();
  assert.equal(requests, 3);
  assert.equal(peak, 3, 'three independent pages should overlap rather than serialize');
});


test('secret preview hydration can update state without rendering an intermediate chat list', async () => {
  const chat = { id: 'secret-1', is_secret: true, last_message_at: '2026-12-20T10:00:00.000Z' };
  let renders = 0;
  const controller = new ConversationStateController({
    repository: {},
    client: null,
    getConversations: () => [chat],
    getUser: () => ({ id: 'me' }),
    getE2EMessageStore: () => ({
      async getConversation() {
        return [{ timestamp: Date.parse('2026-12-20T11:00:00.000Z'), body: 'Локальное сообщение', direction: 'incoming' }];
      }
    }),
    renderList: () => { renders += 1; },
    logger: { warn() {} }
  });

  await controller.hydrateSecretPreviews('me', { render: false });
  assert.equal(chat._rimLastMessagePreview, 'Локальное сообщение');
  assert.equal(renders, 0, 'render suppression must keep the first-paint barrier intact');

  await controller.hydrateSecretPreviews('me');
  assert.equal(renders, 1, 'normal refreshes still render after local E2E hydration');
});


test('E2E realtime projection rejects an older message ID at the same timestamp', () => {
  const timestamp = 1798118400000;
  const createdAt = new Date(timestamp).toISOString();
  const chats = [{
    id: 'secret-1',
    type: 'direct',
    is_secret: true,
    e2e_mode: 'required',
    _rimLastMessageCreatedAt: createdAt,
    _rimLastMessageId: 'm-z',
    _rimLastMessagePreview: 'Новое локальное сообщение'
  }];
  let renders = 0;
  const controller = new ConversationStateController({
    repository: {},
    client: {},
    getConversations: () => chats,
    getUser: () => ({ id: 'me' }),
    getActiveConversation: () => null,
    getMessages: () => [],
    renderList() { renders += 1; },
    logger: { warn() {} }
  });

  assert.equal(controller.noteE2EMessage({
    conversationId: 'secret-1',
    messageId: 'm-a',
    senderId: 'me',
    body: 'Устаревшее сообщение',
    timestamp
  }), false);
  assert.equal(chats[0]._rimLastMessageId, 'm-z');
  assert.equal(chats[0]._rimLastMessagePreview, 'Новое локальное сообщение');
  assert.equal(renders, 0);
});

test('local E2E hydration cannot replace the current preview with an older same-timestamp ID', async () => {
  const timestamp = 1798118400000;
  const createdAt = new Date(timestamp).toISOString();
  const chats = [{
    id: 'secret-1',
    type: 'direct',
    is_secret: true,
    e2e_mode: 'required',
    _rimLastMessageCreatedAt: createdAt,
    _rimLastMessageId: 'm-z',
    _rimLastMessagePreview: 'Новое локальное сообщение'
  }];
  let renders = 0;
  const controller = new ConversationStateController({
    repository: {},
    client: {},
    getConversations: () => chats,
    getUser: () => ({ id: 'me' }),
    getE2EMessageStore: () => ({
      async getConversation() {
        return [{
          messageId: 'm-a',
          body: 'Устаревшее сообщение',
          senderId: 'me',
          timestamp
        }];
      }
    }),
    getActiveConversation: () => null,
    getMessages: () => [],
    renderList() { renders += 1; },
    logger: { warn() {} }
  });

  await controller.hydrateSecretPreviews('me', { render: true });
  assert.equal(chats[0]._rimLastMessageId, 'm-z');
  assert.equal(chats[0]._rimLastMessagePreview, 'Новое локальное сообщение');
  assert.equal(renders, 0);
});


test('unread refresh stops before counting when the account changes during read-state loading', async () => {
  const chats = [{ id: 'a1' }, { id: 'a2' }];
  let user = { id: 'account-a' };
  let releaseReadStates;
  let markReadStatesStarted;
  const readStatesStarted = new Promise(resolve => { markReadStatesStarted = resolve; });
  const counted = [];
  const controller = new ConversationStateController({
    repository: {
      async getReadStates() {
        await new Promise(resolve => {
          releaseReadStates = resolve;
          markReadStatesStarted();
        });
        return Ok([]);
      },
      async countUnreadMessages(id) {
        counted.push(id);
        return Ok(1);
      }
    },
    client: {}, getConversations: () => chats, getUser: () => user,
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} }
  });

  const pending = controller.refreshUnread();
  await readStatesStarted;
  user = { id: 'account-b' };
  releaseReadStates();
  await pending;

  assert.deepEqual(counted, [], 'an obsolete account snapshot must not trigger follow-up count queries');
  assert.equal(chats[0]._rimUnreadCount, undefined);
  assert.equal(chats[1]._rimUnreadCount, undefined);
});

test('unread worker pool stops scheduling queued counts after an account switch', async () => {
  const chats = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }, { id: 'c4' }];
  let user = { id: 'account-a' };
  let markBothStarted;
  const bothStarted = new Promise(resolve => { markBothStarted = resolve; });
  const releases = [];
  const counted = [];
  const controller = new ConversationStateController({
    repository: {
      async getReadStates() { return Ok([]); },
      async countUnreadMessages(id) {
        counted.push(id);
        if (counted.length === 2) markBothStarted();
        await new Promise(resolve => releases.push(resolve));
        return Ok(7);
      }
    },
    client: {}, getConversations: () => chats, getUser: () => user,
    getActiveConversation: () => null, getMessages: () => [], renderList() {}, logger: { warn() {} },
    maxConcurrentCounts: 2
  });

  const pending = controller.refreshUnread();
  await bothStarted;
  user = { id: 'account-b' };
  for (const release of releases) release();
  await pending;

  assert.deepEqual(counted, ['c1', 'c2'], 'workers must not start queued requests for the previous account');
  assert.ok(chats.every(chat => chat._rimUnreadCount === undefined), 'stale counts must never be published');
});
