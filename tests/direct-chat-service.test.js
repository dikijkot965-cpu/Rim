import test from 'node:test';
import assert from 'node:assert/strict';
import { DirectChatService } from '../src/application/direct-chat-service.js';

test('startSecretWith creates a dedicated E2E secret conversation and opens it', async () => {
  const calls = [];
  const service = new DirectChatService({
    client: { rpc: async (name, args) => { calls.push({ name, args }); return { data: 'secret-c1', error: null }; } },
    getUser: () => ({ id: 'user-a' }),
    reloadConversations: async () => calls.push('reload'),
    openConversation: async id => calls.push(['open', id])
  });
  assert.equal((await service.startSecretWith('user-a')).ok, false);
  const result = await service.startSecretWith('user-b');
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    { name: 'rim_create_secret_direct_chat', args: { p_other_user: 'user-b' } },
    'reload', ['open', 'secret-c1']
  ]);
});


test('startWith rejects a successful RPC response without a conversation id', async () => {
  const calls = [];
  const service = new DirectChatService({
    client: { rpc: async () => ({ data: null, error: null }) },
    getUser: () => ({ id: 'user-a' }),
    reloadConversations: async () => calls.push('reload'),
    openConversation: async id => calls.push(['open', id])
  });
  const result = await service.startWith('user-b');
  assert.equal(result.ok, false);
  assert.deepEqual(calls, []);
});

test('startWith does not open a conversation after the account changes during RPC', async () => {
  let currentUser = { id: 'user-a' };
  let resolveRpc;
  const rpc = new Promise(resolve => { resolveRpc = resolve; });
  const calls = [];
  const service = new DirectChatService({
    client: { rpc: async () => rpc },
    getUser: () => currentUser,
    reloadConversations: async () => calls.push('reload'),
    openConversation: async id => calls.push(['open', id])
  });
  const pending = service.startWith('user-b');
  currentUser = { id: 'user-c' };
  resolveRpc({ data: 'conversation-from-old-account', error: null });
  const result = await pending;
  assert.equal(result.ok, false);
  assert.deepEqual(calls, []);
});

test('findByUsername strips @ and normalizes case before lookup', async () => {
  const calls = [];
  const profile = { id: 'user-b', username: 'alice', display_name: 'Alice' };
  const query = { select() { return this; }, eq(column, value) { calls.push([column, value]); return this; }, maybeSingle: async () => ({ data: profile, error: null }) };
  const service = new DirectChatService({ client: { from: () => query }, showProfile: () => calls.push('show') });
  const result = await service.findByUsername('@Alice');
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [['username', 'alice'], 'show']);
});


test('direct-chat operations return a domain error when the repository client is unavailable', async () => {
  const service = new DirectChatService({ getUser: () => ({ id: 'user-a' }) });
  const result = await service.startWith('user-b');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Сервис переписок недоступен/);
  assert.equal(service.inFlight.size, 0);
});
