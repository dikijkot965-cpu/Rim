import test from 'node:test';
import assert from 'node:assert/strict';
import { GroupCommandService } from '../src/application/group-command-service.js';

test('create validates title against the production RPC limit', async () => {
  const service = new GroupCommandService({
    client: { rpc: async () => ({ data: { id: 'g1' }, error: null }) },
    getUser: () => ({ id: 'u1' })
  });
  assert.equal((await service.create({ title: '' })).ok, false);
  assert.equal((await service.create({ title: 'G'.repeat(61) })).ok, false);
});

test('create resolves members and atomically persists creator, visibility and avatar', async () => {
  const calls = [];
  const service = new GroupCommandService({
    client: {
      from() {
        return {
          select() { return this; },
          in() { return Promise.resolve({ data: [{ id: 'u2', username: 'bob' }], error: null }); }
        };
      },
      rpc: async (name, args) => { calls.push({ name, args }); return { data: 'g1', error: null }; },
      storage: { from() { return { upload: async () => ({ error: null }), remove: async () => ({ error: null }) }; } }
    },
    getUser: () => ({ id: 'u1' }),
    closeModal: () => calls.push('close'),
    afterCreate: async () => calls.push('after')
  });
  const result = await service.create({
    title: 'Штаб',
    memberUsernames: ['bob'],
    isPublic: true
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], {
    name: 'rim_create_group_chat_v2',
    args: { p_title: 'Штаб', p_invited_users: ['u2'], p_is_private: false, p_avatar_path: null, p_e2e_enabled: false }
  });
  assert.equal(calls.some(call => call?.name === 'rim_group_update_settings'), false);
  assert.ok(calls.includes('close'));
  assert.ok(calls.includes('after'));
  assert.deepEqual(result.value, { id: 'g1', is_private: false, is_secret: false, e2e_mode: 'off', avatar_path: null });
});

test('create allows a group with no invited members', async () => {
  let payload;
  const service = new GroupCommandService({
    client: { rpc: async (name, args) => { payload = { name, args }; return { data: 'g-empty', error: null }; } },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.create({ title: 'Моя группа', isPublic: false });
  assert.equal(result.ok, true);
  assert.deepEqual(payload, {
    name: 'rim_create_group_chat_v2',
    args: { p_title: 'Моя группа', p_invited_users: [], p_is_private: true, p_avatar_path: null, p_e2e_enabled: false }
  });
});

test('joinPublic uses the server-side public group membership RPC', async () => {
  const calls = [];
  const service = new GroupCommandService({
    client: { rpc: async (name, args) => { calls.push([name, args]); return { data: 'g-public', error: null }; } },
    getUser: () => ({ id: 'u1' }),
    reloadConversations: async () => calls.push('reload'),
    openConversation: async id => calls.push(['open', id])
  });
  const result = await service.joinPublic('g-public');
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [
    ['rim_group_join_public', { p_conversation_id: 'g-public' }],
    'reload',
    ['open', 'g-public']
  ]);
});

test('create removes an uploaded avatar when the atomic RPC rejects the group', async () => {
  const calls = [];
  const service = new GroupCommandService({
    client: {
      storage: { from() { return {
        upload: async path => { calls.push(['upload', path]); return { error: null }; },
        remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
      }; } },
      rpc: async () => ({ data: null, error: new Error('RPC denied') })
    },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.create({
    title: 'Аватарная группа',
    avatarFile: { size: 128, type: 'image/png', name: 'avatar.png' }
  });
  assert.equal(result.ok, false);
  assert.equal(calls[0][0], 'upload');
  assert.equal(calls[1][0], 'remove');
  assert.equal(calls[1][1][0], calls[0][1]);
});

test('secret group creation is private and requests E2E in the atomic RPC', async () => {
  let payload;
  const service = new GroupCommandService({
    client: { rpc: async (name, args) => { payload = { name, args }; return { data: 'g-secret', error: null }; } },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.create({ title: 'Закрытый штаб', isPublic: false, isSecret: true });
  assert.equal(result.ok, true);
  assert.equal(payload.name, 'rim_create_group_chat_v2');
  assert.equal(payload.args.p_is_private, true);
  assert.equal(payload.args.p_e2e_enabled, true);
  assert.equal(result.value.e2e_mode, 'required');
  assert.equal((await service.create({ title: 'Нельзя публичную E2E', isPublic: true, isSecret: true })).ok, false);
});


test('saveSettings rejects title and description outside the server contract before RPC', async () => {
  let calls = 0;
  const service = new GroupCommandService({
    client: { rpc: async () => { calls += 1; return { data: true, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => []
  });
  assert.equal((await service.saveSettings('g1', { title: '', description: '' })).ok, false);
  assert.equal((await service.saveSettings('g1', { title: 'G'.repeat(101), description: '' })).ok, false);
  assert.equal((await service.saveSettings('g1', { title: 'Штаб', description: 'D'.repeat(1001) })).ok, false);
  assert.equal(calls, 0);
});


test('saveSettings reports success after persistence even if modal refresh fails', async () => {
  const warnings = [];
  let rpcCalls = 0;
  let closeCalls = 0;
  const chat = { id: 'g1', title: 'Old title' };
  const service = new GroupCommandService({
    client: {
      rpc: async (name, args) => {
        rpcCalls += 1;
        assert.equal(name, 'rim_group_update_settings');
        assert.equal(args.p_title, 'New title');
        return { data: { id: 'g1', title: 'New title' }, error: null };
      }
    },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [chat],
    closeModal: () => { closeCalls += 1; throw new Error('modal unavailable'); },
    openConversation: async () => { throw new Error('refresh unavailable'); },
    logger: { warn: (event, details) => warnings.push({ event, details }) }
  });

  const result = await service.saveSettings('g1', { title: 'New title', description: 'Updated' });
  assert.equal(result.ok, true);
  assert.equal(rpcCalls, 1);
  assert.equal(closeCalls, 1);
  assert.equal(chat.title, 'New title');
  assert.deepEqual(warnings.map(item => item.event), [
    'group.settings.modal_close.failed',
    'group.settings.refresh.failed'
  ]);
});

test('saveSettings keeps the modal open when the server rejects the mutation', async () => {
  let closeCalls = 0;
  let openCalls = 0;
  const service = new GroupCommandService({
    client: { rpc: async () => ({ data: null, error: new Error('permission denied') }) },
    getUser: () => ({ id: 'u1' }),
    closeModal: () => { closeCalls += 1; },
    openConversation: async () => { openCalls += 1; }
  });

  const result = await service.saveSettings('g1', { title: 'New title' });
  assert.equal(result.ok, false);
  assert.equal(closeCalls, 0);
  assert.equal(openCalls, 0);
});


test('joinPublic remains successful when post-join UI refresh fails', async () => {
  const calls = [];
  const warnings = [];
  const service = new GroupCommandService({
    client: { rpc: async () => { calls.push('rpc'); return { data: 'g1', error: null }; } },
    getUser: () => ({ id: 'u1' }),
    reloadConversations: async () => { calls.push('reload'); throw new Error('offline view'); },
    openConversation: async id => { calls.push(['open', id]); },
    logger: { warn: (event) => warnings.push(event) }
  });
  const result = await service.joinPublic('g1');
  assert.equal(result.ok, true);
  assert.deepEqual(calls, ['rpc', 'reload', ['open', 'g1']]);
  assert.deepEqual(warnings, ['group.join.reload.failed']);
});

test('leave remains successful after the server commits even if conversation reload fails', async () => {
  let rpcCalls = 0;
  const service = new GroupCommandService({
    client: { rpc: async () => { rpcCalls += 1; return { data: true, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    reloadConversations: async () => { throw new Error('reload failed'); }
  });
  const result = await service.leave('g1', { skipConfirm: true });
  assert.equal(result.ok, true);
  assert.equal(rpcCalls, 1);
});


test('group creation remains successful when UI callbacks and logger all throw after RPC', async () => {
  let afterCreateCalls = 0;
  const service = new GroupCommandService({
    client: { rpc: async () => ({ data: 'g1', error: null }) },
    getUser: () => ({ id: 'u1' }),
    closeModal: () => { throw new Error('modal close failed'); },
    afterCreate: async () => { afterCreateCalls += 1; throw new Error('refresh failed'); },
    logger: { warn: () => { throw new Error('logger failed'); } }
  });
  const result = await service.create({ title: 'Тестовая группа' });
  assert.equal(result.ok, true);
  assert.equal(result.value.id, 'g1');
  assert.equal(afterCreateCalls, 1);
});

test('group settings remain successful when error logging itself throws', async () => {
  const service = new GroupCommandService({
    client: { rpc: async () => ({ data: { id: 'g1', title: 'Новое имя' }, error: null }) },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => [{ id: 'g1' }],
    closeModal: () => { throw new Error('close failed'); },
    openConversation: async () => { throw new Error('refresh failed'); },
    logger: { warn: () => { throw new Error('logger failed'); } }
  });
  const result = await service.saveSettings('g1', { title: 'Новое имя' });
  assert.equal(result.ok, true);
});


test('uploadAvatar removes the uploaded object when the conversation lookup throws', async () => {
  const calls = [];
  const service = new GroupCommandService({
    client: {
      storage: { from: () => ({
        upload: async path => { calls.push(['upload', path]); return { error: null }; },
        remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
      }) },
      from: () => ({ select() { return this; }, eq() { return this; }, single: async () => { throw new Error('database connection lost'); } }),
      rpc: async () => { calls.push(['rpc']); return { data: true, error: null }; }
    },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.uploadAvatar('g1', { name: 'avatar.png', type: 'image/png', size: 128 });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /database connection lost/);
  assert.equal(calls[0][0], 'upload');
  assert.equal(calls[1][0], 'remove');
  assert.deepEqual(calls[1][1], [calls[0][1]]);
  assert.equal(calls.some(call => call[0] === 'rpc'), false);
});

test('uploadAvatar remains successful if the local conversation cache callback throws', async () => {
  const service = new GroupCommandService({
    client: {
      storage: { from: () => ({
        upload: async () => ({ error: null }),
        remove: async () => ({ error: null })
      }) },
      from: () => ({ select() { return this; }, eq() { return this; }, single: async () => ({ data: { title: 'Штаб', description: '', is_private: true }, error: null }) }),
      rpc: async () => ({ data: true, error: null })
    },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => { throw new Error('cache unavailable'); },
    logger: { warn: () => { throw new Error('logger unavailable'); } }
  });
  const result = await service.uploadAvatar('g1', { name: 'avatar.png', type: 'image/png', size: 128 });
  assert.equal(result.ok, true);
});


test('saveSettings remains successful when the local conversation cache fails after RPC', async () => {
  const service = new GroupCommandService({
    client: { rpc: async () => ({ data: { id: 'g1', title: 'Новое имя' }, error: null }) },
    getUser: () => ({ id: 'u1' }),
    getConversations: () => { throw new Error('cache unavailable'); },
    logger: { warn: () => { throw new Error('logger unavailable'); } }
  });
  const result = await service.saveSettings('g1', { title: 'Новое имя' });
  assert.equal(result.ok, true);
});


test('group creation preserves the RPC error when avatar cleanup and logging fail', async () => {
  const calls = [];
  const service = new GroupCommandService({
    client: {
      storage: { from: () => ({
        upload: async path => { calls.push(['upload', path]); return { error: null }; },
        remove: async paths => { calls.push(['remove', paths]); return { error: new Error('storage cleanup unavailable') }; }
      }) },
      rpc: async () => ({ data: null, error: new Error('RPC denied') })
    },
    getUser: () => ({ id: 'u1' }),
    logger: { warn: () => { throw new Error('logger unavailable'); } }
  });
  const result = await service.create({
    title: 'Аватарная группа',
    avatarFile: { size: 128, type: 'image/png', name: 'avatar.png' }
  });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /RPC denied/);
  assert.equal(calls[0][0], 'upload');
  assert.equal(calls[1][0], 'remove');
});


test('create rejects malformed profile query rows without trusting unvalidated response data', async () => {
  let rpcCalled = false;
  const service = new GroupCommandService({
    client: {
      from() {
        return {
          select() { return this; },
          in: async () => ({ data: { unexpected: true }, error: null })
        };
      },
      rpc: async () => { rpcCalled = true; return { data: 'g1', error: null }; }
    },
    getUser: () => ({ id: 'u1' })
  });

  const result = await service.create({ title: 'Проверка', memberUsernames: ['missing-user'] });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Некоторые не найдены|некоторые не найдены/i);
  assert.equal(rpcCalled, false);
});

test('joinPublic ignores malformed RPC identifiers and opens the requested group id', async () => {
  const opened = [];
  const service = new GroupCommandService({
    client: { rpc: async () => ({ data: { id: 'unexpected-object' }, error: null }) },
    getUser: () => ({ id: 'u1' }),
    openConversation: async id => opened.push(id)
  });

  const result = await service.joinPublic('g-public');
  assert.equal(result.ok, true);
  assert.equal(result.value, 'g-public');
  assert.deepEqual(opened, ['g-public']);
});

test('missing Supabase client becomes a controlled service failure', async () => {
  const service = new GroupCommandService({ getUser: () => ({ id: 'u1' }) });
  const result = await service.create({ title: 'Без клиента' });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /Supabase client is unavailable/);
});

test('destructive group actions fail closed when confirmation UI is unavailable', async () => {
  let rpcCalls = 0;
  const service = new GroupCommandService({
    client: { rpc: async () => { rpcCalls += 1; return { data: true, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    confirm: undefined
  });

  const leaveResult = await service.leave('g1');
  const removeResult = await service.removeMember('g1', 'u2');

  assert.deepEqual(leaveResult, { ok: true, value: { cancelled: true } });
  assert.deepEqual(removeResult, { ok: true, value: { cancelled: true } });
  assert.equal(rpcCalls, 0);
});
