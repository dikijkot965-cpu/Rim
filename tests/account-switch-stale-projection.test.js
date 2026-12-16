import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationListController } from '../src/application/conversation-list-controller.js';
import { ConversationStateController } from '../src/application/conversation-state-controller.js';
import { ReadReceiptController } from '../src/application/read-receipt-controller.js';

function deferred() {
  let resolve;
  const promise = new Promise(res => { resolve = res; });
  return { promise, resolve };
}

test('conversation list load cannot commit account A data after switching to account B', async () => {
  const request = deferred();
  let user = { id: 'account-a' };
  let committed = null;
  const controller = new ConversationListController({
    repository: { listForUser: () => request.promise },
    getConversations: () => [],
    setConversations: rows => { committed = rows; },
    getUser: () => user,
    avatarUrlFor: async () => null,
    documentRef: { getElementById: () => null },
    windowRef: {}
  });
  const loading = controller.load();
  user = { id: 'account-b' };
  request.resolve({ ok: true, value: [{ id: 'private-a' }] });
  await loading;
  assert.equal(committed, null);
});

test('activity hydration cannot paint another account activity after an account switch', async () => {
  const request = deferred();
  const conversations = [{ id: 'chat-a' }];
  let user = { id: 'account-a' };
  let renders = 0;
  const query = { select() { return this; }, in() { return this; }, order() { return this; }, limit() { return request.promise; } };
  const controller = new ConversationStateController({
    repository: {}, client: { from: () => query },
    getConversations: () => conversations, getUser: () => user,
    getActiveConversation: () => null, getMessages: () => [],
    renderList: () => { renders += 1; }
  });
  const hydration = controller.hydrateActivity();
  user = { id: 'account-b' };
  request.resolve({ data: [{ id: 'message-a', conversation_id: 'chat-a', body: 'private preview', created_at: '2026-12-17T00:00:00Z' }], error: null });
  await hydration;
  assert.equal(conversations[0]._rimLastMessagePreview, undefined);
  assert.equal(renders, 0);
});

test('group read receipts do not infer that every participant has read a message', async () => {
  let queries = 0;
  const controller = new ReadReceiptController({
    client: { from: () => { queries += 1; throw new Error('group read-state query must not run'); } },
    getUser: () => ({ id: 'account-a' }),
    getActiveConversation: () => ({ id: 'group-1', type: 'group' }),
    getMessages: () => [], getPreferences: () => ({ showRead: true })
  });
  const applied = [];
  controller.applyTicks = value => applied.push(value);
  await controller.render();
  assert.equal(queries, 0);
  assert.deepEqual(applied, [null, null]);
});

test('disabling read receipts removes the existing Realtime subscription', async () => {
  let enabled = true;
  let removed = 0;
  const channel = { on() { return this; }, subscribe() { return this; } };
  const controller = new ReadReceiptController({
    client: { channel: () => channel, removeChannel: async () => { removed += 1; } },
    getUser: () => ({ id: 'account-a' }),
    getActiveConversation: () => ({ id: 'chat-a', type: 'direct' }),
    getMessages: () => [], getPreferences: () => ({ showRead: enabled })
  });
  controller.render = async () => {};
  await controller.bind('chat-a');
  enabled = false;
  await controller.bind('chat-a');
  assert.equal(removed, 1);
  assert.equal(controller.channel, null);
});

test('read cursor completion cannot mutate a conversation after an account switch', async () => {
  const request = deferred();
  let user = { id: 'account-a' };
  const conversation = { id: 'chat-a', _rimUnreadCount: 4 };
  let renders = 0;
  const controller = new ConversationStateController({
    repository: { markRead: () => request.promise },
    client: {}, getConversations: () => [conversation], getUser: () => user,
    getActiveConversation: () => conversation,
    getMessages: () => [{ id: 'message-a', created_at: '2026-12-17T00:00:00Z' }],
    renderList: () => { renders += 1; }
  });
  const pending = controller.markActiveConversationRead();
  user = { id: 'account-b' };
  request.resolve({ ok: true, value: true });
  assert.equal(await pending, false);
  assert.equal(conversation._rimUnreadCount, 4);
  assert.equal(renders, 0);
});

test('stale Realtime message callback cannot update the newly active account projection', async () => {
  let user = { id: 'account-a' };
  const conversation = { id: 'chat-a', _rimUnreadCount: 0 };
  let renders = 0;
  const controller = new ConversationStateController({
    repository: {}, client: {},
    getConversations: () => [conversation], getUser: () => user,
    getActiveConversation: () => null, getMessages: () => [],
    renderList: () => { renders += 1; }
  });
  await controller.applyMessageEvent({ eventType: 'INSERT', new: {
    id: 'message-a', conversation_id: 'chat-a', sender_id: 'someone',
    body: 'private preview', created_at: '2026-12-17T00:00:00Z'
  } }, 'account-a');
  user = { id: 'account-b' };
  await controller.applyMessageEvent({ eventType: 'INSERT', new: {
    id: 'message-b', conversation_id: 'chat-a', sender_id: 'someone',
    body: 'stale preview', created_at: '2026-12-17T00:01:00Z'
  } }, 'account-a');
  assert.equal(conversation._rimLastMessagePreview, 'private preview');
  assert.equal(renders, 1);
});

test('concurrent Realtime startup keeps only the latest account subscription', async () => {
  let user = { id: 'account-a' };
  const channels = [];
  const client = {
    channel(name) {
      const channel = { name, on() { return this; }, subscribe() { return this; } };
      channels.push(channel);
      return channel;
    },
    removeChannel: async () => {}
  };
  const controller = new ConversationStateController({
    repository: {}, client, getConversations: () => [], getUser: () => user,
    getActiveConversation: () => null, getMessages: () => [], renderList: () => {}
  });
  const first = controller.startRealtime();
  user = { id: 'account-b' };
  const second = controller.startRealtime();
  await Promise.all([first, second]);
  assert.equal(controller.startedForUser, 'account-b');
  assert.ok(channels.every(channel => channel.name.includes('account-b')));
  await controller.stopRealtime();
});

test('read-receipt subscription is rebound when the authenticated account changes', async () => {
  let user = { id: 'account-a' };
  const callbacks = [];
  const removed = [];
  const client = {
    channel(name) {
      const channel = {
        name,
        on(event, filter, callback) { callbacks.push(callback); return this; },
        subscribe() { return this; }
      };
      return channel;
    },
    removeChannel: async channel => { removed.push(channel.name); }
  };
  const controller = new ReadReceiptController({
    client, getUser: () => user,
    getActiveConversation: () => ({ id: 'chat-a', type: 'direct' }),
    getMessages: () => [], getPreferences: () => ({ showRead: true })
  });
  let renders = 0;
  controller.render = async () => { renders += 1; };
  await controller.bind('chat-a');
  const staleCallback = callbacks[0];
  user = { id: 'account-b' };
  await controller.bind('chat-a');
  await staleCallback();
  assert.equal(controller.boundUserId, 'account-b');
  assert.equal(removed.length, 1);
  assert.equal(renders, 2);
  await controller.dispose();
});
