import test from 'node:test';
import assert from 'node:assert/strict';
import { AdminCommandService } from '../src/application/admin-command-service.js';

test('toggleAds requires admin', async () => {
  const service = new AdminCommandService({
    client: { from() { return { update() { return this; }, eq: async () => ({ error: null }) }; } },
    getUser: () => ({ id: 'u1' }),
    canManage: () => false
  });
  const result = await service.toggleAds(true);
  assert.equal(result.ok, false);
});

test('toggleAds updates platform settings', async () => {
  const calls = [];
  const service = new AdminCommandService({
    client: {
      from(table) {
        calls.push(['from', table]);
        return {
          update(payload) { calls.push(['update', payload]); return this; },
          eq(column, value) { calls.push(['eq', column, value]); return Promise.resolve({ error: null }); }
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    canManage: () => true
  });
  const result = await service.toggleAds(false);
  assert.equal(result.ok, true);
  assert.equal(result.value, false);
  assert.ok(calls.some(call => call[0] === 'update' && call[1].ads_enabled === false));
});

test('setUserRole validates role and calls RPC', async () => {
  const calls = [];
  const service = new AdminCommandService({
    client: {
      rpc: async (name, args) => { calls.push({ name, args }); return { error: null }; }
    },
    getUser: () => ({ id: 'u1' }),
    canManage: () => true
  });
  assert.equal((await service.setUserRole('u2', 'nope')).ok, false);
  const ok = await service.setUserRole('u2', 'moderator');
  assert.equal(ok.ok, true);
  assert.equal(calls[0].name, 'rim_admin_update_user_role');
  assert.equal(calls[0].args.p_role, 'moderator');
});

test('revokeSession fails closed when confirmation UI is unavailable', async () => {
  let rpcCalls = 0;
  const service = new AdminCommandService({
    client: { rpc: async () => { rpcCalls += 1; return { error: null }; } },
    getUser: () => ({ id: 'admin-1' }),
    canManage: () => true,
    confirm: undefined
  });
  const result = await service.revokeSession('session-1');
  assert.deepEqual(result, { ok: true, value: { cancelled: true } });
  assert.equal(rpcCalls, 0);
});

test('admin commands return a controlled error when the Supabase client is missing', async () => {
  const service = new AdminCommandService({
    getUser: () => ({ id: 'admin-1' }),
    canManage: () => true,
    client: null
  });
  const result = await service.listUsers();
  assert.equal(result.ok, false);
  assert.match(String(result.error?.message), /сервис временно недоступен/i);
});

test('notification campaign upload is removed when campaign persistence fails', async () => {
  const removed = [];
  const service = new AdminCommandService({
    client: {
      storage: {
        from() {
          return {
            upload: async () => ({ error: null }),
            getPublicUrl: path => ({ data: { publicUrl: 'https://cdn.example/' + path } }),
            remove: async paths => { removed.push(...paths); return { error: null }; }
          };
        }
      },
      from() {
        return {
          insert() { return this; },
          select() { return this; },
          single: async () => ({ data: null, error: new Error('database unavailable') })
        };
      }
    },
    getUser: () => ({ id: 'admin-1' }),
    canManage: () => true
  });
  const result = await service.createNotificationCampaign({
    title: 'Notice',
    body: 'Maintenance',
    imageFile: { name: 'notice.png', type: 'image/png', size: 128 }
  });
  assert.equal(result.ok, false);
  assert.equal(removed.length, 1);
  assert.match(removed[0], /^admin-1\/notifications\//);
});

test('sendNotice rejects a malformed profile identifier before invoking the RPC', async () => {
  let rpcCalls = 0;
  const service = new AdminCommandService({
    client: {
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: { id: 42 }, error: null })
        };
      },
      rpc: async () => { rpcCalls += 1; return { data: null, error: null }; }
    },
    getUser: () => ({ id: 'admin-1' }),
    canManage: () => true
  });
  const result = await service.sendNotice({ username: 'target-user', title: 'Notice', body: 'Text' });
  assert.equal(result.ok, false);
  assert.equal(rpcCalls, 0);
});

test('notification campaign cleans uploaded media when insert returns no row and no error', async () => {
  const removed = [];
  const service = new AdminCommandService({
    client: {
      storage: {
        from() {
          return {
            upload: async () => ({ error: null }),
            getPublicUrl: path => ({ data: { publicUrl: 'https://cdn.example/' + path } }),
            remove: async paths => { removed.push(...paths); return { error: null }; }
          };
        }
      },
      from() {
        return {
          insert() { return this; },
          select() { return this; },
          single: async () => ({ data: null, error: null })
        };
      }
    },
    getUser: () => ({ id: 'admin-1' }),
    canManage: () => true
  });
  const result = await service.createNotificationCampaign({
    title: 'Notice',
    body: 'Maintenance',
    imageFile: { name: 'notice.png', type: 'image/png', size: 128 }
  });
  assert.equal(result.ok, false);
  assert.equal(removed.length, 1);
});


test('saveAd rejects a malformed campaign identifier before creating targets or financial rows', async () => {
  const tables = [];
  const service = new AdminCommandService({
    client: {
      from(table) {
        tables.push(table);
        return {
          insert() { return this; },
          select() { return this; },
          single: async () => ({ data: { id: { unexpected: true } }, error: null })
        };
      },
      storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }) }) }
    },
    getUser: () => ({ id: 'admin-1' }),
    canManage: () => true
  });

  const result = await service.saveAd({ title: 'Title', body: 'Body', channelId: 'channel-1' });
  assert.equal(result.ok, false);
  assert.deepEqual(tables, ['ad_campaigns']);
});
