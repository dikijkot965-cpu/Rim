import test from 'node:test';
import assert from 'node:assert/strict';
import { ComposeChatService } from '../src/application/compose-chat-service.js';

function profileClient(profile, rpc) {
  const query = { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: profile, error: null }) };
  return { from: () => query, rpc };
}

test('newDirect rejects a successful RPC response without a conversation id', async () => {
  const calls = [];
  const service = new ComposeChatService({
    client: profileClient({ id: 'user-b', username: 'alice' }, async () => ({ data: null, error: null })),
    getUser: () => ({ id: 'user-a' }), prompt: () => 'alice',
    reloadConversations: async () => calls.push('reload'), openConversation: async id => calls.push(['open', id])
  });
  const result = await service.newDirect();
  assert.equal(result.ok, false);
  assert.deepEqual(calls, []);
});

test('newDirect stops before RPC when the account changes during profile lookup', async () => {
  let currentUser = { id: 'user-a' };
  let resolveProfile;
  const profilePromise = new Promise(resolve => { resolveProfile = resolve; });
  const query = { select() { return this; }, eq() { return this; }, maybeSingle: () => profilePromise };
  const calls = [];
  const service = new ComposeChatService({
    client: { from: () => query, rpc: async () => { calls.push('rpc'); return { data: 'conversation', error: null }; } },
    getUser: () => currentUser, prompt: () => 'alice',
    reloadConversations: async () => calls.push('reload'), openConversation: async id => calls.push(['open', id])
  });
  const pending = service.newDirect();
  currentUser = { id: 'user-c' };
  resolveProfile({ data: { id: 'user-b', username: 'alice' }, error: null });
  const result = await pending;
  assert.equal(result.ok, false);
  assert.deepEqual(calls, []);
});

test('newSecretDirect delegates only after same-account profile resolution', async () => {
  const calls = [];
  const service = new ComposeChatService({
    client: profileClient({ id: 'user-b', username: 'alice' }, async () => ({ data: null, error: null })),
    getUser: () => ({ id: 'user-a' }), prompt: () => 'alice',
    startSecretWith: async id => { calls.push(id); return { ok: true, value: 'secret-id' }; }
  });
  const result = await service.newSecretDirect();
  assert.equal(result.ok, true);
  assert.equal(result.value, 'secret-id');
  assert.deepEqual(calls, ['user-b']);
});
