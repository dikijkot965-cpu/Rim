import test from 'node:test';
import assert from 'node:assert/strict';
import { GroupRepository } from '../src/infrastructure/supabase/group-repository.js';

function createClient({
  group = null,
  members = [],
  profiles = [],
  inviteCode = null,
  failTable = null,
  failColumns = null,
  failRpc = false
} = {}) {
  const calls = [];
  const rpcCalls = [];
  return {
    calls,
    rpcCalls,
    rpc(name, args) {
      rpcCalls.push({ name, args });
      if (failRpc) return Promise.resolve({ data: null, error: new Error('RPC failed') });
      if (name !== 'rim_group_get_invite_code') return Promise.resolve({ data: null, error: new Error('unexpected RPC ' + name) });
      return Promise.resolve({ data: inviteCode, error: null });
    },
    from(table) {
      const state = { table, filters: [], orders: [], inFilters: [] };
      const query = {
        select(columns) { state.columns = columns; return this; },
        eq(column, value) { state.filters.push([column, value]); return this; },
        in(column, values) { state.inFilters.push([column, values]); return this; },
        order(column, options) { state.orders.push([column, options]); return this; },
        single() { state.single = true; return this; },
        maybeSingle() { state.maybeSingle = true; return this; },
        then(resolve, reject) {
          calls.push(state);
          if (table === failTable || state.columns === failColumns) {
            return Promise.resolve({ data: null, error: new Error(`${table} failed`) }).then(resolve, reject);
          }

          if (table === 'conversations') {
            const data = state.columns === 'invite_code'
              ? { invite_code: inviteCode }
              : group;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }

          if (table === 'conversation_members') {
            const userFilter = state.filters.find(([column]) => column === 'user_id');
            const data = userFilter
              ? members.find(row => String(row.user_id) === String(userFilter[1])) || null
              : members;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          }

          if (table === 'profiles') {
            return Promise.resolve({ data: profiles, error: null }).then(resolve, reject);
          }

          return Promise.resolve({ data: null, error: new Error(`unexpected table ${table}`) }).then(resolve, reject);
        }
      };
      return query;
    }
  };
}

const baseGroup = overrides => ({
  id: 'g1',
  title: 'Staff',
  description: 'Internal',
  is_private: true,
  created_by: 'owner-1',
  avatar_path: null,
  type: 'group',
  e2e_mode: 'off',
  e2e_epoch: 0,
  e2e_protocol: null,
  ...overrides
});

const defaultMembers = [
  { user_id: 'owner-1', role: 'owner', joined_at: '2026-01-01' },
  { user_id: 'admin-2', role: 'admin', joined_at: '2026-01-02' }
];

const defaultProfiles = [
  { id: 'owner-1', username: 'tsar', display_name: 'Император' },
  { id: 'admin-2', username: 'aide', display_name: 'Помощник' }
];

test('manager projection loads invite code, member roster and profiles only after manager check', async () => {
  const client = createClient({
    group: baseGroup(),
    members: defaultMembers,
    profiles: defaultProfiles,
    inviteCode: 'ABC'
  });

  const result = await new GroupRepository(client).getSettingsProjection('g1', 'owner-1');
  assert.equal(result.ok, true);
  assert.equal(result.value.group.id, 'g1');
  assert.equal(result.value.group.invite_code, 'ABC');
  assert.equal(result.value.members.length, 2);
  assert.equal(result.value.profileById['owner-1'].username, 'tsar');
  assert.equal(result.value.isManager, true);
  assert.equal(result.value.isCreator, true);

  const conversationCalls = client.calls.filter(call => call.table === 'conversations');
  const groupCall = conversationCalls.find(call => call.columns !== 'invite_code');
  const memberCalls = client.calls.filter(call => call.table === 'conversation_members');
  const ownMembershipCall = memberCalls.find(call => call.maybeSingle);
  const membersCall = memberCalls.find(call => !call.maybeSingle);
  const profilesCall = client.calls.find(call => call.table === 'profiles');

  assert.equal(groupCall.columns, 'id,title,description,is_private,created_by,avatar_path,type,e2e_mode,e2e_epoch,e2e_protocol');
  assert.deepEqual(groupCall.filters, [['id', 'g1']]);
  assert.equal(groupCall.single, true);

  assert.equal(ownMembershipCall.columns, 'user_id,role,joined_at');
  assert.deepEqual(ownMembershipCall.filters, [['conversation_id', 'g1'], ['user_id', 'owner-1']]);
  assert.equal(ownMembershipCall.maybeSingle, true);

  assert.deepEqual(client.rpcCalls, [{ name: 'rim_group_get_invite_code', args: { p_conversation_id: 'g1' } }]);
  assert.equal(conversationCalls.length, 1);

  assert.equal(membersCall.columns, 'user_id,role,joined_at');
  assert.deepEqual(membersCall.filters, [['conversation_id', 'g1']]);
  assert.deepEqual(membersCall.orders, [['joined_at', { ascending: true }]]);

  assert.equal(profilesCall.columns, 'id,username,display_name');
  assert.deepEqual(profilesCall.inFilters, [['id', ['owner-1', 'admin-2']]]);
});

test('non-manager projection does not fetch invite code, roster, or other members profiles', async () => {
  const client = createClient({
    group: baseGroup({ created_by: 'owner-1' }),
    members: [
      ...defaultMembers,
      { user_id: 'member-9', role: 'member', joined_at: '2026-01-03' }
    ],
    profiles: defaultProfiles,
    inviteCode: 'MUST-NOT-BE-REQUESTED'
  });

  const result = await new GroupRepository(client).getSettingsProjection('g1', 'member-9');
  assert.equal(result.ok, true);
  assert.equal(result.value.isManager, false);
  assert.equal(result.value.isCreator, false);
  assert.equal(result.value.ownMembership.role, 'member');
  assert.equal(result.value.group.invite_code, null);
  assert.deepEqual(result.value.members, []);
  assert.deepEqual(result.value.profileById, {});

  assert.equal(client.calls.some(call => call.table === 'profiles'), false);
  assert.equal(client.rpcCalls.length, 0);
  assert.equal(client.calls.filter(call => call.table === 'conversations').length, 1);
  assert.equal(client.calls.some(call => call.table === 'conversation_members' && !call.maybeSingle), false);
});

test('group settings rejects missing conversation id or user before querying', async () => {
  const client = createClient();
  const repository = new GroupRepository(client);
  const missingId = await repository.getSettingsProjection('', 'u1');
  const missingUser = await repository.getSettingsProjection('g1', null);
  assert.equal(missingId.ok, false);
  assert.equal(missingUser.ok, false);
  assert.equal(client.calls.length, 0);
});

test('group settings rejects non-group conversations', async () => {
  const client = createClient({
    group: baseGroup({ id: 'dm1', type: 'direct', created_by: 'u1' }),
    members: [{ user_id: 'u1', role: 'owner', joined_at: '2026-01-01' }]
  });
  const result = await new GroupRepository(client).getSettingsProjection('dm1', 'u1');
  assert.equal(result.ok, false);
  assert.match(String(result.error.message), /Группа не найдена/);
  assert.equal(client.rpcCalls.length, 0);
});

test('group settings propagates failures from the initial read model', async () => {
  const client = createClient({ failTable: 'conversations' });
  const result = await new GroupRepository(client).getSettingsProjection('g1', 'u1');
  assert.equal(result.ok, false);
  assert.match(String(result.error.message), /conversations failed/);
});

test('manager projection propagates invite-code lookup failures', async () => {
  const client = createClient({
    group: baseGroup(),
    members: defaultMembers,
    failRpc: true
  });
  const result = await new GroupRepository(client).getSettingsProjection('g1', 'owner-1');
  assert.equal(result.ok, false);
  assert.match(String(result.error.message), /RPC failed/);
  assert.equal(client.calls.some(call => call.table === 'conversation_members' && !call.maybeSingle), false);
  assert.equal(client.calls.some(call => call.table === 'profiles'), false);
});
