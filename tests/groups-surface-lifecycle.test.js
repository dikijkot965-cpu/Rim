import test from 'node:test';
import assert from 'node:assert/strict';
import { bindGroupsSurface } from '../src/composition/groups-surface.js';

const routeNames = [
  'rimOpenGroupSettings', 'rimOpenZladenConsole', 'rimOpenGroupDirectory',
  'rimJoinPublicGroup', 'rimSaveGroupSettings', 'rimGroupAddMember',
  'rimGroupAddZladen', 'rimGroupRemoveMember', 'rimGroupSetRole',
  'rimGroupLeave', 'rimUploadGroupAvatar', 'rimGroupMakeInvite',
  'rimCopyGroupInvite', 'rimGroupRevokeInvite', 'rimGroupTransferOwner',
  'rimJoinGroupByInvite'
];

function createHarness({ notify = () => {}, logger = { info() {}, warn() {}, error() {} }, client } = {}) {
  const values = new Map();
  const previous = Object.fromEntries(routeNames.map(name => [name, function previousRoute() { return name; }]));
  const windowRef = {
    ...previous,
    __RIM_GROUP_SETTINGS_OWNED: false,
    __RIM_GROUP_COMMANDS_OWNED: false,
    navigator: { clipboard: { writeText: async () => {} } },
    prompt: () => null,
    closeModal() {},
    loadConversations: async () => {},
    openConversation: async () => {}
  };
  const documentRef = { getElementById: () => null };
  const repository = {
    getSettingsProjection: async () => ({ ok: false, error: new Error('unused') }),
    getDirectory: async () => ({ ok: true, value: { groups: [], joinedGroupIds: [], hasMore: false, nextOffset: 0 } })
  };
  const container = {
    get(token) {
      if (token === 'groupRepository') return repository;
      if (token === 'groupDirectoryRepository') return repository;
      if (token === 'zladenBot') return null;
      throw new Error('Unexpected dependency: ' + token);
    },
    value(token, value) { values.set(token, value); }
  };
  let dispose;
  const lifecycle = { add(fn) { dispose = fn; } };
  const binding = bindGroupsSurface({
    client,
    getUser: () => ({ id: 'user-1' }),
    getConversations: () => [],
    notify,
    container,
    lifecycle,
    documentRef,
    windowRef
  });
  return { binding, container, dispose: () => dispose(), windowRef, previous, values };
}

test('group surface installs all compatibility routes and restores previous owners on dispose', () => {
  const harness = createHarness();
  const { windowRef, previous } = harness;
  for (const name of routeNames) {
    assert.equal(typeof windowRef[name], 'function', name + ' must be installed');
    assert.notEqual(windowRef[name], previous[name], name + ' must replace the prior route');
  }
  assert.equal(windowRef.__RIM_GROUP_SETTINGS_OWNED, true);
  assert.equal(windowRef.__RIM_GROUP_COMMANDS_OWNED, true);

  harness.dispose();
  for (const name of routeNames) assert.equal(windowRef[name], previous[name], name + ' must restore its previous owner');
  assert.equal(windowRef.__RIM_GROUP_SETTINGS_OWNED, false);
  assert.equal(windowRef.__RIM_GROUP_COMMANDS_OWNED, false);
  harness.dispose();
});

test('group surface cleanup does not erase routes installed by a newer owner', () => {
  const harness = createHarness();
  const newerOwner = () => 'new owner';
  harness.windowRef.rimGroupLeave = newerOwner;
  harness.dispose();
  assert.equal(harness.windowRef.rimGroupLeave, newerOwner);
  for (const name of routeNames.filter(name => name !== 'rimGroupLeave')) {
    assert.equal(harness.windowRef[name], harness.previous[name]);
  }
});

test('out-of-order teardown skips an already-disposed parent route owner', () => {
  const first = createHarness();
  const secondRepository = {
    getSettingsProjection: async () => ({ ok: false, error: new Error('unused') }),
    getDirectory: async () => ({ ok: true, value: { groups: [], joinedGroupIds: [], hasMore: false, nextOffset: 0 } })
  };
  const secondContainer = {
    get(token) {
      if (token === 'groupRepository' || token === 'groupDirectoryRepository') return secondRepository;
      if (token === 'zladenBot') return null;
      throw new Error('Unexpected dependency: ' + token);
    },
    value() {}
  };
  const second = bindGroupsSurface({
    container: secondContainer,
    getUser: () => ({ id: 'user-2' }),
    getConversations: () => [],
    documentRef: { getElementById: () => null, querySelector: () => null },
    windowRef: first.windowRef
  });
  const secondRoute = first.windowRef.rimGroupLeave;

  // Dispose the older composition while the newer one still owns the route.
  first.dispose();
  assert.equal(first.windowRef.rimGroupLeave, secondRoute);
  assert.equal(first.windowRef.__RIM_GROUP_SETTINGS_OWNED, true);
  assert.equal(first.windowRef.__RIM_GROUP_COMMANDS_OWNED, true);

  // The newer disposer must skip the now-disposed parent and restore the
  // original route, not resurrect the handler from the first composition.
  second.dispose();
  assert.equal(first.windowRef.rimGroupLeave, first.previous.rimGroupLeave);
  assert.equal(first.windowRef.__RIM_GROUP_SETTINGS_OWNED, false);
  assert.equal(first.windowRef.__RIM_GROUP_COMMANDS_OWNED, false);
});

test('group surface exposes its owned controllers through the dependency container', () => {
  const harness = createHarness();
  assert.equal(harness.values.get('groupSettings'), harness.binding.groupSettings);
  assert.equal(harness.values.get('groupCommands'), harness.binding.groupCommands);
  assert.equal(harness.values.get('groupDirectory'), harness.binding.groupDirectory);
  assert.equal(harness.values.get('zladenGroupConsole'), harness.binding.zladenConsole);
  harness.dispose();
});


test('throwing notification adapters cannot turn successful group mutations into failures', async () => {
  const h = createHarness({
    notify() { throw new Error('notification service unavailable'); },
    client: { rpc: async () => ({ data: 'group-1', error: null }) }
  });
  const result = await h.windowRef.rimJoinPublicGroup('group-1');
  assert.equal(result.ok, true);
  h.dispose();
});

test('throwing notification adapters cannot mask group command errors', async () => {
  const h = createHarness({
    notify() { throw new Error('notification service unavailable'); },
    client: { rpc: async () => ({ data: null, error: new Error('permission denied') }) }
  });
  const result = await h.windowRef.rimJoinPublicGroup('group-1');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /permission denied/);
  h.dispose();
});


test('throwing diagnostics cannot mask a failed group command when notifications also fail', async () => {
  const h = createHarness({
    notify() { throw new Error('notification service unavailable'); },
    logger: {
      info() {},
      warn() { throw new Error('diagnostics unavailable'); },
      error() {}
    },
    client: { rpc: async () => ({ data: null, error: new Error('permission denied') }) }
  });
  const result = await h.windowRef.rimJoinPublicGroup('group-1');
  assert.equal(result.ok, false);
  assert.match(result.error.message, /permission denied/);
  h.dispose();
});
