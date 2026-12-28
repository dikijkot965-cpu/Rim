import test from 'node:test';
import assert from 'node:assert/strict';
import { GroupDirectoryRepository } from '../src/infrastructure/supabase/group-directory-repository.js';
import { GroupDirectoryController, renderPublicGroupDirectory } from '../src/application/group-directory-controller.js';

function queryClient({ groups = [], signed = [], failRpc = false } = {}) {
  const calls = [];
  return {
    calls,
    async rpc(name, args) {
      calls.push({ name, args });
      if (failRpc) return { data: null, error: new Error('RPC failed') };
      return { data: groups, error: null };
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

test('group directory repository uses the least-privilege RPC and filters unsafe projections defensively', async () => {
  const client = queryClient({
    groups: [
      { id: 'g1', title: 'Открытая', description: 'Клуб', avatar_path: 'g1.png', is_member: true },
      { id: 'g2', title: 'Секретная', is_secret: true, is_member: false },
      { id: 'g3', title: 'E2E', e2e_mode: 'required', is_member: false },
      { id: 'g4', title: 'Личная', is_private: true, is_member: false }
    ],
    signed: [{ path: 'g1.png', signedUrl: 'https://storage.example/g1.png' }]
  });
  const result = await new GroupDirectoryRepository(client).getDirectory('u1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.groups.map(group => group.id), ['g1']);
  assert.deepEqual(result.value.joinedGroupIds, ['g1']);
  assert.equal(result.value.groups[0].avatar_url, 'https://storage.example/g1.png');
  assert.deepEqual(client.calls, [{
    name: 'rim_group_directory_list',
    args: { p_search: '', p_limit: 100, p_offset: 0 }
  }]);
  const searchClient = queryClient();
  await new GroupDirectoryRepository(searchClient).getDirectory('u1', { search: '  книги  ' });
  assert.equal(searchClient.calls[0].args.p_search, 'книги');
});

test('group directory repository returns a bounded next-page cursor', async () => {
  const client = queryClient({
    groups: [
      { id: 'g1', title: 'Группа 1', is_member: false },
      { id: 'g2', title: 'Группа 2', is_member: true }
    ]
  });
  const result = await new GroupDirectoryRepository(client, { limit: 2 }).getDirectory('u1', { offset: 4 });
  assert.equal(result.ok, true);
  assert.equal(result.value.hasMore, true);
  assert.equal(result.value.nextOffset, 6);
  assert.equal(client.calls[0].args.p_offset, 4);
});

test('group directory repository stops pagination at the RPC offset ceiling', async () => {
  const client = queryClient({
    groups: [
      { id: 'g1', title: 'Группа 1', is_member: false },
      { id: 'g2', title: 'Группа 2', is_member: false }
    ]
  });
  const result = await new GroupDirectoryRepository(client, { limit: 2 }).getDirectory('u1', { offset: 9999 });
  assert.equal(client.calls[0].args.p_offset, 9999);
  assert.equal(result.value.nextOffset, 10000);
  assert.equal(result.value.hasMore, false);
});

test('group directory repository rejects missing users and propagates RPC failures', async () => {
  const missing = await new GroupDirectoryRepository(queryClient()).getDirectory('');
  assert.equal(missing.ok, false);
  assert.match(missing.error.message, /вход в РИМ/);
  const failed = await new GroupDirectoryRepository(queryClient({ failRpc: true })).getDirectory('u1');
  assert.equal(failed.ok, false);
  assert.match(failed.error.message, /RPC failed/);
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

test('public group directory appends pages without duplicating cards', async () => {
  const root = fakeRoot();
  const controller = new GroupDirectoryController({
    repository: { async getDirectory(_userId, { offset }) {
      return offset === 0
        ? { ok: true, value: { groups: [{ id: 'g1', title: 'Первая группа' }], joinedGroupIds: [], hasMore: true, nextOffset: 1 } }
        : { ok: true, value: { groups: [{ id: 'g1', title: 'Первая группа обновлена' }, { id: 'g2', title: 'Вторая группа' }], joinedGroupIds: ['g2'], hasMore: false, nextOffset: 3 } };
    } },
    groupCommands: {}, getUser: () => ({ id: 'u1' }),
    documentRef: { querySelector: () => root }, windowRef: { showModal: () => true }
  });
  controller.root = root;
  await controller.load();
  assert.match(root.list.innerHTML, /Показать ещё/);
  assert.doesNotMatch(root.list.innerHTML, /disabled/);
  await controller.handleClick({ target: { closest: () => ({ dataset: { rgdAction: 'more' } }) } });
  assert.match(root.list.innerHTML, /Первая группа обновлена/);
  assert.match(root.list.innerHTML, /Вторая группа/);
  assert.doesNotMatch(root.list.innerHTML, /Показать ещё/);
  assert.equal((root.list.innerHTML.match(/data-group-id="g1"/g) || []).length, 1);
  controller.dispose();
});

test('public group directory sends search terms to the RPC and ignores stale search responses', async () => {
  const root = fakeRoot();
  const searches = [];
  let resolveFirst;
  const first = new Promise(resolve => { resolveFirst = resolve; });
  const controller = new GroupDirectoryController({
    repository: { getDirectory(_userId, { search }) {
      searches.push(search);
      if (search === '') return first;
      return Promise.resolve({ ok: true, value: { groups: [
        { id: 'g2', title: 'Городские новости', description: 'События' }
      ], joinedGroupIds: [] } });
    } },
    groupCommands: {}, getUser: () => ({ id: 'u1' }),
    documentRef: { querySelector: () => root }, windowRef: { showModal: () => true }
  });
  controller.root = root;
  const initialLoad = controller.load();
  await controller.onInput({ target: { matches: () => true, value: 'новости' } });
  resolveFirst({ ok: true, value: { groups: [
    { id: 'g1', title: 'Книжный клуб', description: 'Литература' }
  ], joinedGroupIds: [] } });
  await initialLoad;
  assert.deepEqual(searches, ['', 'новости']);
  assert.match(root.list.innerHTML, /Городские новости/);
  assert.doesNotMatch(root.list.innerHTML, /Книжный клуб/);
  controller.dispose();
});

test('public group directory shows a load error without falsely reporting an empty catalogue', async () => {
  const root = fakeRoot();
  const controller = new GroupDirectoryController({
    repository: { async getDirectory() { return { ok: false, error: new Error('Каталог недоступен') }; } },
    groupCommands: {}, getUser: () => ({ id: 'u1' }),
    documentRef: { querySelector: () => root }, windowRef: { showModal: () => true }
  });
  controller.root = root;
  await controller.load();
  assert.match(root.list.innerHTML, /Каталог недоступен/);
  assert.doesNotMatch(root.list.innerHTML, /Публичных групп пока нет/);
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


test('group directory repository fails closed on string private flags and case-insensitive E2E modes', async () => {
  const client = queryClient({
    groups: [
      { id: 'g1', title: 'Private string flag', is_private: 'true' },
      { id: 'g2', title: 'Secret numeric flag', is_secret: 1 },
      { id: 'g3', title: 'E2E uppercase', e2e_mode: 'REQUIRED' },
      { id: 'g4', title: 'Public', is_member: true, is_private: 'false' },
      { id: 'g5', title: 'Unknown visibility', is_private: 'maybe' }
    ]
  });
  const result = await new GroupDirectoryRepository(client).getDirectory('u1');
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.groups.map(group => group.id), ['g4']);
  assert.deepEqual(result.value.joinedGroupIds, ['g4']);
  const blankUser = await new GroupDirectoryRepository(queryClient()).getDirectory('   ');
  assert.equal(blankUser.ok, false);
});

test('group directory remains available when optional avatar signing fails', async () => {
  const client = queryClient({ groups: [{ id: 'g1', title: 'Public', avatar_path: 'g1.png' }] });
  client.storage.from = () => ({ createSignedUrls: async () => { throw new Error('storage unavailable'); } });
  const result = await new GroupDirectoryRepository(client).getDirectory('u1');
  assert.equal(result.ok, true);
  assert.equal(result.value.groups.length, 1);
  assert.equal(result.value.groups[0].avatar_url, undefined);
});

test('public group renderer omits invalid creation timestamps instead of rendering Invalid Date', () => {
  const html = renderPublicGroupDirectory([{ id: 'g-invalid-date', title: 'Публичная группа', created_at: 'not-a-calendar-date' }]);
  assert.doesNotMatch(html, /Invalid Date/);
});

test('group directory repository can be composed before Supabase client availability', async () => {
  const repository = new GroupDirectoryRepository(undefined);
  const result = await repository.getDirectory('u1');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /RPC client is unavailable/);
});
