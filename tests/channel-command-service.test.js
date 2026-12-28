import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelCommandService } from '../src/application/channel-command-service.js';

test('join calls rim_channel_join and reloads directory', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; }
    },
    getUser: () => ({ id: 'u1' }),
    reloadDirectory: async () => { calls.push('dir'); },
    reloadChannel: async id => { calls.push(['ch', id]); },
    reopenSettings: async () => {}
  });
  const result = await service.join('c1');
  assert.equal(result.ok, true);
  assert.equal(calls[0].name, 'rim_channel_join');
  assert.equal(calls[0].args.p_channel_id, 'c1');
  assert.ok(calls.includes('dir'));
});

test('leave can cancel without RPC', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: { rpc: async (...a) => { calls.push(a); return { error: null }; } },
    getUser: () => ({ id: 'u1' }),
    confirm: () => false,
    reloadDirectory: async () => {},
    reloadChannel: async () => {},
    reopenSettings: async () => {}
  });
  const result = await service.leave('c1');
  assert.equal(result.ok, true);
  assert.equal(result.value.cancelled, true);
  assert.equal(calls.length, 0);
});

test('moderate mute validates hours', async () => {
  const service = new ChannelCommandService({
    client: { rpc: async () => ({ error: null }) },
    getUser: () => ({ id: 'u1' }),
    prompt: () => '99999',
    confirm: () => true,
    reloadDirectory: async () => {},
    reloadChannel: async () => {},
    reopenSettings: async () => {}
  });
  const result = await service.moderate('c1', 'u2', 'mute');
  assert.equal(result.ok, false);
});

test('moderate ban calls RPC with action ban', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; }
    },
    getUser: () => ({ id: 'u1' }),
    confirm: () => true,
    prompt: () => 'spam',
    reloadDirectory: async () => {},
    reloadChannel: async () => {},
    reopenSettings: async () => { calls.push('settings'); }
  });
  const result = await service.moderate('c1', 'u2', 'ban');
  assert.equal(result.ok, true);
  assert.equal(calls[0].args.p_action, 'ban');
  assert.ok(calls.includes('settings'));
});


test('revokeInvite refreshes channel settings after the revoke RPC succeeds', async () => {
  const calls = [];
  const warnings = [];
  const service = new ChannelCommandService({
    client: {
      rpc: async (name, args) => {
        calls.push({ name, args });
        return { error: null };
      }
    },
    getUser: () => ({ id: 'u1' }),
    reopenSettings: async () => { calls.push('refresh'); },
    logger: { warn: event => warnings.push(event) }
  });
  const result = await service.revokeInvite('invite-42', { skipConfirm: true });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    { name: 'rim_channel_revoke_invite', args: { p_invite_id: 'invite-42' } },
    'refresh'
  ]);
  assert.deepEqual(warnings, []);
});

test('revokeInvite does not refresh settings when the revoke RPC fails', async () => {
  let refreshCalls = 0;
  const service = new ChannelCommandService({
    client: { rpc: async () => ({ error: new Error('permission denied') }) },
    getUser: () => ({ id: 'u1' }),
    reopenSettings: async () => { refreshCalls += 1; }
  });
  const result = await service.revokeInvite('invite-42', { skipConfirm: true });
  assert.equal(result.ok, false);
  assert.equal(refreshCalls, 0);
});


test('changeAvatar removes the uploaded object when the channel update throws', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      storage: { from: () => ({
        upload: async path => { calls.push(['upload', path]); return { error: null }; },
        remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
      }) },
      from: () => ({ update: () => ({ eq: async () => { throw new Error('database connection lost'); } }) })
    },
    getUser: () => ({ id: 'u1' }),
    getChannel: () => ({ id: 'c1' })
  });
  const result = await service.changeAvatar({ name: 'avatar.png', type: 'image/png', size: 128 });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /database connection lost/);
  assert.equal(calls[0][0], 'upload');
  assert.equal(calls[1][0], 'remove');
  assert.deepEqual(calls[1][1], [calls[0][1]]);
});


test('channel creation remains successful when UI callbacks and logging fail after RPC', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: { rpc: async () => { calls.push('rpc'); return { data: 'c1', error: null }; } },
    getUser: () => ({ id: 'u1' }),
    closeModal: () => { calls.push('close'); throw new Error('close failed'); },
    reloadDirectory: async () => { calls.push('directory'); throw new Error('directory refresh failed'); },
    reloadChannel: async id => { calls.push(['open', id]); throw new Error('channel refresh failed'); },
    logger: { warn: () => { throw new Error('logger failed'); } }
  });
  const result = await service.create({ title: 'Новости' });
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'c1');
  assert.deepEqual(calls, ['rpc', 'close', 'directory', ['open', 'c1']]);
});


test('setMemberRoleByUsername rejects unsupported roles before database access', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      from: table => { calls.push(['from', table]); throw new Error('must not query'); },
      rpc: async (...args) => { calls.push(['rpc', ...args]); return { error: null, data: true }; }
    },
    getUser: () => ({ id: 'admin' }),
    getChannel: () => ({ id: 'c1' })
  });
  const result = await service.setMemberRoleByUsername({ username: 'somebody', role: 'editor' });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Недопустимая роль/);
  assert.deepEqual(calls, []);
});

test('setMemberRoleByUsername accepts only deployed role values', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      from: table => {
        calls.push(['from', table]);
        return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { id: 'u2' }, error: null }) }) }) };
      },
      rpc: async (name, args) => { calls.push(['rpc', name, args]); return { data: true, error: null }; }
    },
    getUser: () => ({ id: 'admin' }),
    getChannel: () => ({ id: 'c1' }),
    reopenSettings: async () => {}
  });
  for (const role of ['admin', 'moderator', 'subscriber']) {
    const result = await service.setMemberRoleByUsername({ username: 'person', role });
    assert.equal(result.ok, true);
  }
  assert.equal(calls.filter(call => call[0] === 'rpc').length, 3);
});


test('createInvite accepts explicit unlimited settings without prompting and refreshes settings', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: { rpc: async (name, args) => { calls.push({ name, args }); return { data: { id: 'invite-1', invite_code: 'abc' }, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    getChannel: () => ({ id: 'c1' }),
    prompt: () => { throw new Error('explicit options must not prompt'); },
    reopenSettings: async () => calls.push('unexpected-refresh')
  });
  const result = await service.createInvite({ maxUses: null, days: null });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    { name: 'rim_channel_create_invite', args: { p_channel_id: 'c1', p_max_uses: null, p_expires_at: null } }
  ]);
});

test('createInvite rejects invalid explicit limits before RPC', async () => {
  let calls = 0;
  const service = new ChannelCommandService({
    client: { rpc: async () => { calls += 1; return { data: { id: 'invite-1' }, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    getChannel: () => ({ id: 'c1' })
  });
  assert.equal((await service.createInvite({ maxUses: 0, days: null })).ok, false);
  assert.equal((await service.createInvite({ maxUses: null, days: 3651 })).ok, false);
  assert.equal(calls, 0);
});


test('setMemberRoleByUsername rejects malformed usernames before profile lookup', async () => {
  let queries = 0;
  const service = new ChannelCommandService({
    client: { from: () => { queries += 1; throw new Error('must not query'); } },
    getUser: () => ({ id: 'owner' }),
    getChannel: () => ({ id: 'channel-1' })
  });
  for (const username of ['bad name', 'x', 'user<script>', 'user/name']) {
    const result = await service.setMemberRoleByUsername({ username, role: 'admin' });
    assert.equal(result.ok, false);
    assert.match(result.error.message, /Username должен содержать/);
  }
  assert.equal(queries, 0);
});

test('moderate enforces mute duration even when prompts are skipped', async () => {
  let calls = 0;
  const service = new ChannelCommandService({
    client: { rpc: async () => { calls += 1; return { error: null }; } },
    getUser: () => ({ id: 'admin' })
  });
  for (const durationHours of [null, 0, -1, 8761, 1.5, '24']) {
    const result = await service.moderate('channel-1', 'user-2', 'mute', { skipPrompts: true, durationHours });
    assert.equal(result.ok, false);
    assert.match(result.error.message, /от 1 до 8760/);
  }
  assert.equal(calls, 0);
});

test('moderation reason is normalized and capped to the database contract', async () => {
  let rpcArgs = null;
  const service = new ChannelCommandService({
    client: { rpc: async (_name, args) => { rpcArgs = args; return { error: null }; } },
    getUser: () => ({ id: 'admin' })
  });
  const result = await service.moderate('channel-1', 'user-2', 'mute', {
    skipPrompts: true,
    durationHours: 24,
    reason: '  ' + 'x'.repeat(700) + '  '
  });
  assert.equal(result.ok, true);
  assert.equal(rpcArgs.p_reason.length, 500);
  assert.equal(rpcArgs.p_reason, 'x'.repeat(500));
});


test('destructive channel actions fail closed when confirmation UI is unavailable', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: { rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; } },
    getUser: () => ({ id: 'admin' }),
    getChannel: () => ({ id: 'channel-1' })
  });

  const leave = await service.leave('channel-1');
  const revoke = await service.revokeInvite('invite-1');
  const ban = await service.moderate('channel-1', 'user-2', 'ban');

  for (const result of [leave, revoke, ban]) {
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, { cancelled: true });
  }
  assert.deepEqual(calls, []);
});
