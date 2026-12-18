import test from 'node:test';
import assert from 'node:assert/strict';
import { GroupDirectoryRepository } from '../src/infrastructure/supabase/group-directory-repository.js';
import { GroupDirectoryController, renderPublicGroupDirectory } from '../src/application/group-directory-controller.js';

function queryClient({ groups = [], memberships = [], signed = [], fail = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const state = { table, filters: [], inFilters: [], notFilters: [], orders: [], limit: null };
      const query = {
        select(columns) { state.columns = columns; return this; },
        eq(column, value) { state.filters.push([column, value]); return this; },
        in(column, values) { state.inFilters.push([column, values]); return this; },
        not(column, operator, value) { state.notFilters.push([column, operator, value]); return this; },
        order(column, options) { state.orders.push([column, options]); return this; },
        limit(value) { state.limit = value; return this; },
        then(resolve, reject) {
          calls.push(state);
          if (fail === table) return Promise.resolve({ data: null, error: new Error(table + ' failed') }).then(resolve, reject);
          const data = table === 'conversations' ? groups : table === 'conversation_members' ? memberships : [];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return query;
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, 'avatars');
        return { async createSignedUrls(paths, ttl) {
          assert.equal(ttl, 1800);
          return { data: signed.filter(item => paths.includes(item.path)), error: null };
        } };
      }
    }
  };
}

function fakeRoot() {
  const listeners = new Map();
  const list = { innerHTML: '' };
  return {
    list,
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) { if (listeners.get(type) === handler) listeners.delete(type); },
    querySelector(selector) { return selector === '[data-rgd-list]' ? list : null; },
    contains(node) { return Boolean(node); },
    dispatch(type, event) { listeners.get(type)?.(event); }
  };
}

test('group directory repository asks RLS for public non-secret groups and filters protected rows defensively', async () => {
  const client = queryClient({
    groups: [
      { id: 'g1', title: 'Открытая', type: 'group', is_private: false, is_secret: false, e2e_mode: 'off', avatar_path: 'g1.png' },
      { id: 'g2', title: 'Секретная', type: 'group', is_private: false, is_secret: true, e2e_mode: 'off' },
      { id: 'g3', title: 'E2E', type: 'group', is_private: false, is_secret: false, e2e_mode: 'required' },
      { id: 'g4', title: 'Личная', type: 'group', is_private: true, is_secret: false, e2e_mode: 'off' }
    ],
    memberships: [{ conversation_id: 'g1' }],
    signed: [{ path: 'g1.png', signedUrl: 'https://storage.example/g1.png' }]
  });
  const result = await new GroupDirectoryRepository(client).getDirectory('u1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.groups.map(group => group.id), ['g1']);
  assert.deepEqual(result.value.joinedGroupIds, ['g1']);
  assert.equal(result.value.groups[0].avatar_url, 'https://storage.example/g1.png');
  const groupQuery = client.calls.find(call => call.table === 'conversations');
  assert.deepEqual(groupQuery.filters, [['type', 'group'], ['is_private', false], ['is_secret', false]]);
  assert.deepEqual(groupQuery.notFilters, [['e2e_mode', 'in', '(pending,required)']]);
  assert.equal(groupQuery.limit, 100);
  const memberQuery = client.calls.find(call => call.table === 'conversation_members');
  assert.deepEqual(memberQuery.filters, [['user_id', 'u1']]);
  assert.deepEqual(memberQuery.inFilters, [['conversation_id', ['g1']]]);
});

test('group directory repository rejects missing users and propagates membership failures', async () => {
  const missing = await new GroupDirectoryRepository(queryClient()).getDirectory('');
  assert.equal(missing.ok, false);
  assert.match(missing.error.message, /вход в РИМ/);
  const client = queryClient({
    groups: [{ id: 'g1', title: 'Открытая', type: 'group', is_private: false, is_secret: false, e2e_mode: 'off' }],
    fail: 'conversation_members'
  });
  const failed = await new GroupDirectoryRepository(client).getDirectory('u1');
  assert.equal(failed.ok, false);
  assert.match(failed.error.message, /conversation_members failed/);
});

test('public group cards escape untrusted text and expose only data actions', () => {
  const html = renderPublicGroupDirectory([
    { id: 'g" data-x="1', title: '<script>alert(1)</script>', description: 'x" onmouseover="bad', is_private: false }
  ]);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&quot; onmouseover=&quot;bad/);
  assert.match(html, /data-rgd-action="join"/);
  assert.doesNotMatch(html, /\sonclick=/);
});

test('public group directory search filters the loaded read model', async () => {
  const root = fakeRoot();
  const controller = new GroupDirectoryController({
    repository: { async getDirectory() { return { ok: true, value: { groups: [
      { id: 'g1', title: 'Книжный клуб', description: 'Литература' },
      { id: 'g2', title: 'Городские новости', description: 'События' }
    ], joinedGroupIds: [] } }; } },
    groupCommands: {}, getUser: () => ({ id: 'u1' }),
    documentRef: { querySelector: () => root }, windowRef: { showModal: () => true }
  });
  controller.root = root;
  await controller.load();
  assert.match(root.list.innerHTML, /Книжный клуб/);
  controller.query = 'новости';
  controller.render();
  assert.match(root.list.innerHTML, /Городские новости/);
  assert.doesNotMatch(root.list.innerHTML, /Книжный клуб/);
  controller.dispose();
});

test('public group directory opens joined groups and joins public groups through the server command service', async () => {
  const root = fakeRoot();
  const calls = [];
  const controller = new GroupDirectoryController({
    repository: { async getDirectory() { return { ok: true, value: { groups: [], joinedGroupIds: [] } }; } },
    groupCommands: { async joinPublic(id) { calls.push(['join', id]); return { ok: true, value: id }; } },
    getUser: () => ({ id: 'u1' }),
    documentRef: { querySelector: () => root },
    windowRef: {
      showModal: () => true,
      closeModal: () => calls.push(['close']),
      async openConversation(id) { calls.push(['open', id]); }
    },
    notify: message => calls.push(['notify', message])
  });
  await controller.open();
  await controller.handleClick({ target: { closest: () => ({ dataset: { rgdAction: 'open', groupId: 'g1' } }) } });
  assert.deepEqual(calls.slice(0, 2), [['close'], ['open', 'g1']]);

  controller.root = root;
  await controller.handleClick({ target: { closest: () => ({ disabled: false, dataset: { rgdAction: 'join', groupId: 'g2' } }) } });
  assert.deepEqual(calls.slice(2), [['join', 'g2'], ['notify', 'Вы вступили в группу.'], ['close']]);
  controller.dispose();
});

test('public group directory re-enables a join action when the command service rejects', async () => {
  const root = fakeRoot();
  const button = { disabled: false, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; }, dataset: { rgdAction: 'join', groupId: 'g1' } };
  const controller = new GroupDirectoryController({
    repository: { async getDirectory() { return { ok: true, value: { groups: [], joinedGroupIds: [] } }; } },
    groupCommands: { async joinPublic() { throw new Error('network unavailable'); } },
    getUser: () => ({ id: 'u1' }), documentRef: { querySelector: () => root },
    windowRef: { closeModal() {} }, notify() {}
  });
  controller.root = root;
  await assert.rejects(
    controller.handleClick({ target: { closest: () => button } }),
    /network unavailable/
  );
  assert.equal(button.disabled, false);
  assert.equal(button.attributes['aria-busy'], undefined);
  controller.dispose();
});

test('public group directory refuses actions after disposal and handles stale loads', async () => {
  let resolveFirst;
  const first = new Promise(resolve => { resolveFirst = resolve; });
  let calls = 0;
  const root = fakeRoot();
  const controller = new GroupDirectoryController({
    repository: { getDirectory() {
      calls++;
      return calls === 1 ? first : Promise.resolve({ ok: true, value: { groups: [{ id: 'new', title: 'Новая группа' }], joinedGroupIds: [] } });
    } },
    groupCommands: {}, getUser: () => ({ id: 'u1' }),
    documentRef: { querySelector: () => root }, windowRef: { showModal: () => true }
  });
  controller.root = root;
  const oldLoad = controller.load();
  await controller.load();
  resolveFirst({ ok: true, value: { groups: [{ id: 'old', title: 'Старый результат' }], joinedGroupIds: [] } });
  await oldLoad;
  assert.match(root.list.innerHTML, /Новая группа/);
  assert.doesNotMatch(root.list.innerHTML, /Старый результат/);
  controller.dispose();
  assert.equal(await controller.handleClick({ target: { closest: () => ({ dataset: { rgdAction: 'open', groupId: 'g1' } }) } }), false);
});
