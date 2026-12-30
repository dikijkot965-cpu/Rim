import test from 'node:test';
import assert from 'node:assert/strict';
import { E2EScopeRepository } from '../src/infrastructure/supabase/e2e-scope-repository.js';

test('E2EScopeRepository fails closed until protocol adapter is ready', async () => {
  const repository = new E2EScopeRepository({ rpc: async () => ({ data: true, error: null }) }, { protocolReady: false });
  const result = await repository.requestEnable({ type: 'group', id: 'g1', is_private: true });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /зашифрованного обмена/);
});

test('E2EScopeRepository refuses public channels before making a backend request', async () => {
  let called = false;
  const repository = new E2EScopeRepository({ rpc: async () => { called = true; return { data: true, error: null }; } }, { protocolReady: true });
  const result = await repository.requestEnable({ type: 'channel', id: 'c1', is_public: true });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});


test('E2E scope readiness reads the same device registry used by the Signal relay', async () => {
  const calls = [];
  const responses = {
    conversations: { data: { id: 'direct-1', type: 'direct', is_secret: true, e2e_mode: 'required', e2e_epoch: 1 }, error: null },
    conversation_members: { data: [{ user_id: 'user-a' }, { user_id: 'user-b' }], error: null },
  };
  const client = {
    rpc(name, args) {
      calls.push({ rpc: name, args });
      assert.equal(name, 'rim_e2e_get_scope_device_readiness');
      return Promise.resolve({ data: [
        { user_id: 'user-a', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
        { user_id: 'user-b', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
      ], error: null });
    },
    from(table) {
      calls.push({ table });
      const state = { table };
      const query = {
        select(fields) { state.fields = fields; return query; },
        eq(key, value) { (state.filters ||= []).push([key, value]); return query; },
        in(key, value) { (state.filters ||= []).push([key, value]); return query; },
        maybeSingle: async () => responses[state.table],
        then(resolve, reject) { return Promise.resolve(responses[state.table]).then(resolve, reject); },
      };
      return query;
    },
  };
  const repository = new E2EScopeRepository(client, { protocolReady: true });
  const result = await repository.getScope({ type: 'direct', id: 'direct-1' }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.readiness.ready, true);
  assert.equal(result.value.peerUserId, 'user-b');
  assert.ok(calls.some(call => call.rpc === 'rim_e2e_get_scope_device_readiness'));
  assert.ok(!calls.some(call => call.table === 'rim_e2e_relay_devices'));
  assert.ok(!calls.some(call => call.table === 'rim_e2e_devices'));
});

test('E2E scope readiness RPC is membership-scoped and exposes only active registered device metadata', async () => {
  const migration = await import('node:fs').then(fs => fs.readFileSync(new URL('../supabase/migrations/20261122053218_rim_iteration_145_e2e_scope_readiness_rpc.sql', import.meta.url), 'utf8'));
  assert.match(migration, /security definer/i);
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /conversation_access_denied/);
  assert.match(migration, /channel_access_denied/);
  assert.match(migration, /devices\.registered = true/);
  assert.match(migration, /grant execute .* to authenticated/i);
  assert.match(migration, /revoke all .* from public, anon/i);
  assert.doesNotMatch(migration, /grant select .*rim_e2e_relay_devices/i);
});


test('ordinary direct chats remain outside the E2E path even if scope metadata is otherwise present', async () => {
  let rpcCalls = 0;
  const client = {
    rpc: async () => { rpcCalls++; return { data: [], error: null }; },
    from() {
      const response = { data: { id: 'ordinary-direct', type: 'direct', is_secret: false, e2e_mode: 'off', e2e_epoch: 0 }, error: null };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response };
      return query;
    }
  };
  const repository = new E2EScopeRepository(client, { protocolReady: true });
  const result = await repository.getScope({ type: 'direct', id: 'ordinary-direct' }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.enabled, false);
  assert.match(result.value.readiness.reason, /отдельного секретного личного чата/);
  assert.equal(rpcCalls, 0);
});

test('ineligible public scopes allow plaintext only when database mode is explicitly off', async () => {
  const cases = [
    { table: 'conversations', input: { type: 'group', id: 'public-group', is_private: false }, row: { id: 'public-group', type: 'group', is_private: false } },
    { table: 'channels', input: { type: 'private_channel', id: 'public-channel', is_public: true }, row: { id: 'public-channel', is_public: true } }
  ];
  for (const item of cases) {
    for (const mode of ['off', 'pending', 'required']) {
      const client = {
        from(table) {
          assert.equal(table, item.table);
          const response = { data: { ...item.row, e2e_mode: mode }, error: null };
          const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response };
          return query;
        }
      };
      const repository = new E2EScopeRepository(client);
      const result = await repository.getScope(item.input, 'user-a');
      if (mode === 'off') {
        assert.equal(result.ok, true);
        assert.equal(result.value.enabled, false);
      } else {
        assert.equal(result.ok, false, `${item.input.type} with ${mode} must not fall through to plaintext`);
        assert.match(result.error.message, /конфликтует с типом или приватностью/i);
      }
    }
  }
});

test('ordinary direct chats require an explicit false secret flag before plaintext is allowed', async () => {
  const client = {
    from() {
      const response = { data: { id: 'ambiguous-direct', type: 'direct', is_secret: null, e2e_mode: 'off' }, error: null };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response };
      return query;
    }
  };
  const result = await new E2EScopeRepository(client).getScope({ type: 'direct', id: 'ambiguous-direct' }, 'user-a');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /не удалось подтвердить тип личной переписки/i);
});

test('ordinary direct chats reject pending, required and unknown E2E states', async () => {
  for (const mode of ['pending', 'required', null]) {
    const client = {
      from() {
        const response = { data: { id: 'ordinary-direct', type: 'direct', is_secret: false, e2e_mode: mode }, error: null };
        const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response };
        return query;
      }
    };
    const result = await new E2EScopeRepository(client).getScope({ type: 'direct', id: 'ordinary-direct' }, 'user-a');
    assert.equal(result.ok, false);
    assert.match(result.error.message, /несовместимое состояние E2E/i);
  }
});

test('plaintext is permitted only for off scopes; pending private groups are quarantined without relay lookup', async () => {
  for (const mode of ['off', 'pending']) {
    let rpcCalls = 0;
    const client = {
      rpc: async () => { rpcCalls++; return { data: [], error: null }; },
      from() {
        const response = { data: { id: 'group-1', type: 'group', is_private: true, e2e_mode: mode, e2e_epoch: 0 }, error: null };
        const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response };
        return query;
      }
    };
    const repository = new E2EScopeRepository(client, { protocolReady: false });
    const result = await repository.getScope({ type: 'group', id: 'group-1', is_private: true }, 'user-a');
    assert.equal(result.ok, true);
    assert.equal(result.value.enabled, mode === 'pending');
    assert.equal(Boolean(result.value.pendingActivation), mode === 'pending');
    if (mode === 'pending') assert.match(result.value.readiness.reason, /заблокирована/i);
    assert.equal(rpcCalls, 0);
  }
});

test('pending private channels are marked E2E-enforced and block plaintext operations', async () => {
  const client = {
    rpc: async () => { throw new Error('device readiness must not be queried for pending scopes'); },
    from() {
      const response = { data: { id: 'channel-1', is_public: false, e2e_mode: 'pending', e2e_epoch: 0 }, error: null };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response };
      return query;
    }
  };
  const repository = new E2EScopeRepository(client);
  const result = await repository.getScope({ type: 'private_channel', id: 'channel-1', is_public: false }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.enabled, true);
  assert.equal(result.value.pendingActivation, true);
});

test('missing E2E foundation column preserves legacy mode only for a confirmed ordinary direct chat', async () => {
  const client = { from() {
    let fields = '';
    const query = {
      select(value) { fields = value; return query; },
      eq() { return query; },
      maybeSingle: async () => fields.includes('e2e_mode')
        ? ({ data: null, error: { code: '42703', message: 'column conversations.e2e_mode does not exist' } })
        : ({ data: { id: 'direct-1', is_secret: false }, error: null })
    };
    return query;
  } };
  const repository = new E2EScopeRepository(client, { protocolReady: false });
  const result = await repository.getScope({ type: 'direct', id: 'direct-1' }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.enabled, false);
  assert.equal(result.value.schemaUnavailable, true);
});

test('missing E2E foundation column never downgrades a secret direct chat to plaintext', async () => {
  const client = { from() {
    let fields = '';
    const query = {
      select(value) { fields = value; return query; },
      eq() { return query; },
      maybeSingle: async () => fields.includes('e2e_mode')
        ? ({ data: null, error: { code: '42703', message: 'column conversations.e2e_mode does not exist' } })
        : ({ data: { id: 'secret-direct', is_secret: true }, error: null })
    };
    return query;
  } };
  const result = await new E2EScopeRepository(client).getScope({ type: 'direct', id: 'secret-direct' }, 'user-a');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /E2E-схема недоступна/i);
});


test('unknown E2E mode is not silently treated as plaintext-off', async () => {
  const client = { from() {
    const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => ({ data: { id: 'direct-1', type: 'direct', is_secret: true, e2e_mode: null }, error: null }) };
    return query;
  } };
  const repository = new E2EScopeRepository(client, { protocolReady: false });
  const result = await repository.getScope({ type: 'direct', id: 'direct-1' }, 'user-a');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /обязательного E2E/);
});

test('private group and channel requests activate only after a verified scope exchange', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: name === 'rim_e2e_activate_scope' ? { e2e_mode: 'required', e2e_epoch: 1 } : { e2e_mode: 'pending' }, error: null }; } };
  const repository = new E2EScopeRepository(client, { isScopeVerified: scope => scope.id === 'g1' || scope.id === 'ch1' });
  const group = await repository.requestEnable({ type: 'group', id: 'g1', is_private: true });
  const channel = await repository.requestEnable({ type: 'private_channel', id: 'ch1', is_public: false });
  assert.equal(group.ok, true);
  assert.equal(channel.ok, true);
  assert.deepEqual(calls.map(call => call.name), ['rim_e2e_request_scope_enable', 'rim_e2e_activate_scope', 'rim_e2e_request_scope_enable', 'rim_e2e_activate_scope']);
});

test('group and private-channel readiness returns the full member list for pairwise fan-out', async () => {
  const client = {
    rpc: async () => ({ data: [{ user_id: 'user-a', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' }, { user_id: 'user-b', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' }], error: null }),
    from(table) {
      const response = table === 'conversations'
        ? { data: { id: 'g1', type: 'group', is_private: true, e2e_mode: 'required', e2e_epoch: 1 }, error: null }
        : { data: [{ user_id: 'user-a' }, { user_id: 'user-b' }], error: null };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response, then(resolve, reject) { return Promise.resolve(response).then(resolve, reject); } };
      return query;
    }
  };
  const repository = new E2EScopeRepository(client, { isScopeVerified: () => true });
  const result = await repository.getScope({ type: 'group', id: 'g1', is_private: true }, 'user-a');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.memberUserIds, ['user-a', 'user-b']);
  assert.equal(result.value.readiness.ready, true);
});

test('existing direct chats cannot be converted to E2E through the group/channel activation RPC', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { accepted: true }, error: null }; } };
  const repository = new E2EScopeRepository(client, {
    protocolReady: true,
    isScopeVerified: () => true
  });
  const pending = await repository.requestPending({ type: 'direct', id: 'direct-1' });
  const activation = await repository.activateScope({ type: 'direct', id: 'direct-1' });
  const combined = await repository.requestEnable({ type: 'direct', id: 'direct-1' });
  assert.equal(pending.ok, false);
  assert.equal(activation.ok, false);
  assert.equal(combined.ok, false);
  assert.match(combined.error.message, /секретный чат/);
  assert.equal(calls.length, 0);
});

test('active participant devices plus connected Signal mailbox permit transport before identity verification', async () => {
  const client = {
    rpc: async () => ({ data: [
      { user_id: 'user-a', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
      { user_id: 'user-b', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' }
    ], error: null }),
    from(table) {
      const response = table === 'conversations'
        ? { data: { id: 'direct-transport', type: 'direct', is_secret: true, e2e_mode: 'required', e2e_epoch: 1 }, error: null }
        : { data: [{ user_id: 'user-a' }, { user_id: 'user-b' }], error: null };
      const query = { select() { return query; }, eq() { return query; }, maybeSingle: async () => response, then(resolve, reject) { return Promise.resolve(response).then(resolve, reject); } };
      return query;
    }
  };
  const repository = new E2EScopeRepository(client, {
    isScopeVerified: () => false,
    isTransportReady: () => true
  });
  const result = await repository.getScope({ type: 'direct', id: 'direct-transport' }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.readiness.ready, true);
  assert.equal(result.value.readiness.transportReady, true);
  assert.equal(result.value.readiness.peerExchangeVerified, false);
  assert.deepEqual(result.value.readiness.missingUserIds, []);
});


test('secret direct scope readiness is independent of peer acceptance', async () => {
  const calls = [];
  const members = [{ user_id: 'user-a' }, { user_id: 'user-b' }];
  const conversation = { id: 'direct-no-consent', type: 'direct', is_secret: true, e2e_mode: 'required', e2e_epoch: 1 };
  const devices = [
    { user_id: 'user-a', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
    { user_id: 'user-b', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' }
  ];
  const client = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      assert.equal(name, 'rim_e2e_get_scope_device_readiness');
      return { data: devices, error: null };
    },
    from(table) {
      const filters = [];
      const query = {
        select() { return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        maybeSingle: async () => {
          if (table === 'conversations') return { data: conversation, error: null };
          if (table === 'conversation_members' && filters.some(([key, value]) => key === 'user_id' && value === 'user-a')) {
            return { data: { user_id: 'user-a' }, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          const response = table === 'conversation_members'
            ? { data: members, error: null }
            : { data: null, error: null };
          return Promise.resolve(response).then(resolve, reject);
        }
      };
      return query;
    }
  };
  const repository = new E2EScopeRepository(client, {
    protocolReady: false,
    isPeerExchangeVerified: () => false,
    isTransportReady: () => true
  });
  const result = await repository.getScope({ type: 'direct', id: 'direct-no-consent' }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.enabled, true);
  assert.equal(result.value.peerUserId, 'user-b');
  assert.equal(result.value.readiness.ready, true);
  assert.equal(result.value.readiness.transportReady, true);
  assert.equal(result.value.readiness.peerExchangeVerified, false);
  assert.equal('invitationStatus' in result.value, false);
  assert.deepEqual(calls.map(call => call.name), ['rim_e2e_get_scope_device_readiness']);
});

test('E2EScopeRepository exposes no peer invitation mutation methods', () => {
  const repository = new E2EScopeRepository({ rpc: async () => ({ data: true, error: null }) });
  for (const method of [
    'getDirectInvitationStatus',
    'acceptDirectInvitation',
    'cancelDirectInvitation',
    'declineDirectInvitation'
  ]) {
    assert.equal(typeof repository[method], 'undefined');
  }
});

test('secret direct chats never fall back to plaintext when E2E mode is off or pending', async () => {
  for (const mode of ['off', 'pending']) {
    let tableReads = 0;
    const client = {
      from(table) {
        tableReads += 1;
        assert.equal(table, 'conversations');
        const response = { data: { id: 'secret-corrupt', type: 'direct', is_secret: true, e2e_mode: mode, e2e_epoch: 1 }, error: null };
        const query = {
          select() { return query; },
          eq() { return query; },
          maybeSingle: async () => response
        };
        return query;
      },
      rpc: async () => { throw new Error('No E2E RPC may run for an invalid secret-chat mode'); }
    };
    const repository = new E2EScopeRepository(client);
    const result = await repository.getScope({ type: 'direct', id: 'secret-corrupt', is_secret: true }, 'user-a');
    assert.equal(result.ok, false, `mode ${mode} must fail closed`);
    assert.match(result.error.message, /plaintext fallback/i);
    assert.equal(tableReads, 1);
  }
});


test('incoming E2E messages require current membership of both sender and receiver and matching scope epoch', async () => {
  const responses = {
    conversations: { data: { id: 'secret-direct', type: 'direct', is_secret: true, e2e_mode: 'required', e2e_epoch: 7 }, error: null },
    conversation_members: [{ user_id: 'user-a' }, { user_id: 'user-b' }]
  };
  const client = {
    rpc: async name => {
      assert.equal(name, 'rim_e2e_get_scope_device_readiness');
      return { data: [
        { user_id: 'user-a', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
        { user_id: 'user-b', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' }
      ], error: null };
    },
    from(table) {
      let filters = [];
      const query = {
        select() { return query; },
        eq(key, value) { filters.push([key, value]); return query; },
        maybeSingle: async () => {
          if (table === 'conversations') return responses.conversations;
          const members = responses.conversation_members;
          return filters.some(([key]) => key === 'user_id')
            ? { data: members.find(row => row.user_id === filters.find(([k]) => k === 'user_id')[1]) || null, error: null }
            : { data: members, error: null };
        },
        then(resolve, reject) {
          if (table !== 'conversation_members') return Promise.resolve({ data: null, error: null }).then(resolve, reject);
          return Promise.resolve({ data: responses.conversation_members, error: null }).then(resolve, reject);
        }
      };
      return query;
    }
  };
  const repository = new E2EScopeRepository(client, { isTransportReady: () => true });
  const accepted = await repository.authorizeIncomingMessage({
    conversationId: 'secret-direct', scopeEpoch: 7,
    senderUserId: 'user-b', recipientId: 'user-a', localUserId: 'user-a'
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.value.scopeType, 'direct');

  const stale = await repository.authorizeIncomingMessage({
    conversationId: 'secret-direct', scopeType: 'direct', scopeEpoch: 6,
    senderUserId: 'user-b', recipientId: 'user-a', localUserId: 'user-a'
  });
  assert.equal(stale.ok, false);
  assert.match(stale.error.message, /версия E2E-переписки изменилась/i);

  const removedSender = await repository.authorizeIncomingMessage({
    conversationId: 'secret-direct', scopeType: 'direct', scopeEpoch: 7,
    senderUserId: 'user-c', recipientId: 'user-a', localUserId: 'user-a'
  });
  assert.equal(removedSender.ok, false);
  assert.match(removedSender.error.message, /больше не является участником/i);

  const wrongRecipient = await repository.authorizeIncomingMessage({
    conversationId: 'secret-direct', scopeType: 'direct', scopeEpoch: 7,
    senderUserId: 'user-b', recipientId: 'user-c', localUserId: 'user-a'
  });
  assert.equal(wrongRecipient.ok, false);
  assert.match(wrongRecipient.error.message, /не адресован этому участнику/i);
});

test('secret direct chat is send-ready with registered devices and connected relay before optional identity ACK', async () => {
  const responses = {
    conversations: { data: { id: 'direct-first-message', type: 'direct', is_secret: true, e2e_mode: 'required', e2e_epoch: 1 }, error: null },
    conversation_members: { data: [{ user_id: 'user-a' }, { user_id: 'user-b' }], error: null },
  };
  const client = {
    rpc: async name => {
      assert.equal(name, 'rim_e2e_get_scope_device_readiness');
      return { data: [
        { user_id: 'user-a', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
        { user_id: 'user-b', status: 'active', protocol_profile: 'OPEN-E2EE-SP1' },
      ], error: null };
    },
    from(table) {
      const query = {
        select() { return query; },
        eq() { return query; },
        maybeSingle: async () => responses[table],
        then(resolve, reject) { return Promise.resolve(responses[table]).then(resolve, reject); },
      };
      return query;
    },
  };
  const repository = new E2EScopeRepository(client, {
    protocolReady: false,
    isTransportReady: () => true
  });
  const result = await repository.getScope({ type: 'direct', id: 'direct-first-message' }, 'user-a');
  assert.equal(result.ok, true);
  assert.equal(result.value.readiness.ready, true);
  assert.equal(result.value.readiness.transportReady, true);
  assert.equal(result.value.readiness.peerExchangeVerified, false);
  assert.equal(result.value.readiness.reason, null);
});


test('E2E scope repository accepts the legacy isScopeVerified callback alias without weakening transport readiness', async () => {
  const repository = new E2EScopeRepository({ rpc: async () => ({ data: [], error: null }) }, {
    protocolReady: false,
    isScopeVerified: () => true,
    isTransportReady: () => false
  });
  assert.equal(repository.isPeerExchangeVerified({ type: 'direct', id: 'd1' }), true);
  assert.equal(repository.isTransportReady({ type: 'direct', id: 'd1' }), false);
});

test('scope eligibility is derived from persisted type and privacy, not caller flags', async () => {
  const cases = [
    {
      input: { type: 'group', id: 'group-public', is_private: true },
      row: { id: 'group-public', type: 'group', is_private: false, e2e_mode: 'required', e2e_epoch: 1 },
      message: /Режим E2E конфликтует/
    },
    {
      input: { type: 'private_channel', id: 'channel-public', is_public: false },
      row: { id: 'channel-public', is_public: true, e2e_mode: 'required', e2e_epoch: 1 },
      message: /Режим E2E конфликтует/
    },
    {
      input: { type: 'direct', id: 'group-id' },
      row: { id: 'group-id', type: 'group', is_private: true, is_secret: false, e2e_mode: 'off', e2e_epoch: 0 },
      message: /Тип переписки не совпадает/
    }
  ];
  for (const item of cases) {
    let membershipReads = 0;
    const client = {
      from(table) {
        const query = {
          select() { return query; },
          eq() { return query; },
          maybeSingle: async () => ({ data: item.row, error: null }),
          then(resolve, reject) {
            membershipReads += 1;
            return Promise.resolve({ data: [], error: null }).then(resolve, reject);
          }
        };
        return query;
      },
      rpc: async () => { throw new Error('ineligible scope must not query device readiness'); }
    };
    const result = await new E2EScopeRepository(client).getScope(item.input, 'user-1');
    assert.equal(result.ok, false);
    assert.match(result.error.message, item.message);
    assert.equal(membershipReads, 0);
  }
});
