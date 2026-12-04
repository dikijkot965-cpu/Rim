import test from 'node:test';
import assert from 'node:assert/strict';
import { ChannelCommandService } from '../src/application/channel-command-service.js';

test('create calls the atomic channel RPC with selected privacy and catalog metadata', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      rpc: async (name, args) => { calls.push({ name, args }); return { data: 'channel-1', error: null }; }
    },
    getUser: () => ({ id: 'u1' }),
    closeModal: () => calls.push('close'),
    reloadDirectory: async () => calls.push('directory'),
    reloadChannel: async id => calls.push(['open', id])
  });
  const result = await service.create({
    title: 'Новости',
    description: 'Канал проекта',
    username: 'rim_news',
    isPublic: true
  });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0], {
    name: 'rim_create_channel',
    args: {
      p_title: 'Новости',
      p_description: 'Канал проекта',
      p_username: 'rim_news',
      p_is_public: true,
      p_avatar_path: null,
      p_e2e_enabled: false
    }
  });
  assert.equal(result.value.id, 'channel-1');
  assert.equal(result.value.is_public, true);
  assert.ok(calls.includes('close'));
  assert.ok(calls.includes('directory'));
  assert.ok(calls.some(call => Array.isArray(call) && call[0] === 'open' && call[1] === 'channel-1'));
});

test('create rejects an invalid username before making a server request', async () => {
  let called = false;
  const service = new ChannelCommandService({
    client: { rpc: async () => { called = true; return { data: 'channel-1', error: null }; } },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.create({ title: 'Новости', username: 'bad handle' });
  assert.equal(result.ok, false);
  assert.equal(called, false);
});

test('create cleans up an uploaded avatar when the atomic RPC fails', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: {
      storage: { from: () => ({
        upload: async path => { calls.push(['upload', path]); return { error: null }; },
        remove: async paths => { calls.push(['remove', paths]); return { error: null }; }
      }) },
      rpc: async () => ({ data: null, error: new Error('RPC denied') })
    },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.create({
    title: 'Новости',
    avatarFile: { size: 128, type: 'image/png', name: 'avatar.png' }
  });
  assert.equal(result.ok, false);
  assert.equal(calls[0][0], 'upload');
  assert.equal(calls[1][0], 'remove');
  assert.equal(calls[1][1][0], calls[0][1]);
});

test('secret channel creation is private and requests E2E in the atomic RPC', async () => {
  const calls = [];
  const service = new ChannelCommandService({
    client: { rpc: async (name, args) => { calls.push({ name, args }); return { data: 'channel-secret', error: null }; } },
    getUser: () => ({ id: 'u1' })
  });
  const result = await service.create({ title: 'Закрытые известия', isPublic: false, isSecret: true });
  assert.equal(result.ok, true);
  assert.equal(calls[0].name, 'rim_create_channel');
  assert.equal(calls[0].args.p_is_public, false);
  assert.equal(calls[0].args.p_e2e_enabled, true);
  assert.equal(result.value.e2e_mode, 'required');
  assert.equal((await service.create({ title: 'Публичный секрет', isPublic: true, isSecret: true })).ok, false);
});


test('join remains successful when post-join directory refresh fails', async () => {
  let rpcCalls = 0;
  let channelRefreshes = 0;
  const warnings = [];
  const service = new ChannelCommandService({
    client: { rpc: async () => { rpcCalls += 1; return { data: true, error: null }; } },
    getUser: () => ({ id: 'u1' }),
    reloadDirectory: async () => { throw new Error('directory unavailable'); },
    reloadChannel: async () => { channelRefreshes += 1; },
    logger: { warn: event => warnings.push(event) }
  });
  const result = await service.join('c1');
  assert.equal(result.ok, true);
  assert.equal(rpcCalls, 1);
  assert.equal(channelRefreshes, 1);
  assert.deepEqual(warnings, ['channel.join.directory.failed']);
});

test('saveSettings remains successful after database updates when channel refresh fails', async () => {
  let updateCalls = 0;
  let discussionCalls = 0;
  const service = new ChannelCommandService({
    client: {
      from: () => ({
        update: () => { updateCalls += 1; return {
          eq: () => ({ select: () => ({ single: async () => ({
            data: { id: 'c1', title: 'Обновлённый канал' }, error: null
          }) }) })
        }; }
      }),
      rpc: async () => { discussionCalls += 1; return { data: true, error: null }; }
    },
    getUser: () => ({ id: 'u1' }),
    getChannel: () => ({ id: 'c1' }),
    setChannel: () => {},
    reloadChannel: async () => { throw new Error('refresh unavailable'); },
    logger: { warn: () => {} }
  });
  const result = await service.saveSettings({
    title: 'Обновлённый канал',
    description: 'Описание',
    username: '',
    isPublic: true
  });
  assert.equal(result.ok, true);
  assert.equal(updateCalls, 1);
  assert.equal(discussionCalls, 1);
});


test('saveSettings remains successful when local state callback throws after persistence', async () => {
  const service = new ChannelCommandService({
    client: {
      from: () => ({
        update: () => ({ eq: () => ({ select: () => ({ single: async () => ({
          data: { id: 'c1', title: 'Обновлённый канал' }, error: null
        }) }) }) })
      }),
      rpc: async () => ({ data: true, error: null })
    },
    getUser: () => ({ id: 'u1' }),
    getChannel: () => ({ id: 'c1' }),
    setChannel: () => { throw new Error('state adapter unavailable'); },
    reloadChannel: async () => {},
    logger: { warn: () => {} }
  });
  const result = await service.saveSettings({ title: 'Обновлённый канал', isPublic: true });
  assert.equal(result.ok, true);
});
