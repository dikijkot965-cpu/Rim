import test from 'node:test';
import assert from 'node:assert/strict';
import { AppBootstrapController } from '../src/application/app-bootstrap-controller.js';

function classList(initial = []) {
  const values = new Set(initial);
  return {
    add(value) { values.add(value); },
    remove(value) { values.delete(value); },
    contains(value) { return values.has(value); }
  };
}

test('app shell stays hidden until profile and conversations hydrate, then reveals before background sections', async () => {
  let resolveConversations;
  const appClasses = classList();
  const authClasses = classList();
  const loadingClasses = classList(['hidden']);
  const bodyClasses = classList();
  const nodes = {
    app: { classList: appClasses },
    authScreen: { classList: authClasses },
    rimAppLoading: { classList: loadingClasses, setAttribute() {}, removeAttribute() {} },
    chatHeadStatus: { textContent: '' }
  };
  const order = [];
  const controller = new AppBootstrapController({
    documentRef: { body: { classList: bodyClasses }, getElementById: id => nodes[id] || null },
    windowRef: {},
    getUser: () => ({ id: 'u1' }),
    loadProfile: async () => { order.push('profile'); },
    loadConversations: () => new Promise(resolve => { order.push('conversations'); resolveConversations = resolve; }),
    loadSettings: async () => { order.push('settings'); },
    loadChannels: async () => { order.push('channels'); }
  });
  const pending = controller.initialize();
  await Promise.resolve();
  assert.equal(appClasses.contains('hidden'), true);
  assert.equal(bodyClasses.contains('rim-app-ready'), false);
  assert.equal(loadingClasses.contains('hidden'), false);
  assert.deepEqual(order, ['profile', 'conversations']);
  resolveConversations();
  await pending;
  assert.equal(appClasses.contains('hidden'), false);
  assert.equal(bodyClasses.contains('rim-app-ready'), true);
  assert.equal(loadingClasses.contains('hidden'), true);
  assert.ok(order.indexOf('settings') > order.indexOf('conversations'));
  assert.ok(order.indexOf('channels') > order.indexOf('conversations'));
});

test('app bootstrap does not reveal the previous account after a mid-hydration sign-out', async () => {
  let user = { id: 'u1' };
  let resolveConversations;
  const appClasses = classList(['hidden']);
  const bodyClasses = classList();
  const loadingClasses = classList();
  const nodes = {
    app: { classList: appClasses },
    authScreen: { classList: classList() },
    rimAppLoading: { classList: loadingClasses, setAttribute() {}, removeAttribute() {} }
  };
  const controller = new AppBootstrapController({
    documentRef: { body: { classList: bodyClasses }, getElementById: id => nodes[id] || null },
    windowRef: {},
    getUser: () => user,
    loadProfile: async () => {},
    loadConversations: () => new Promise(resolve => { resolveConversations = resolve; })
  });
  const pending = controller.initialize();
  await Promise.resolve();
  user = null;
  resolveConversations();
  await pending;
  assert.equal(appClasses.contains('hidden'), true);
  assert.equal(bodyClasses.contains('rim-app-ready'), false);
});


test('concurrent first-login initialization callers share one hydration promise', async () => {
  let releaseProfile, profileCalls = 0, conversationCalls = 0;
  const nodes = {
    app: { classList: classList(['hidden']) },
    authScreen: { classList: classList() },
    rimAppLoading: { classList: classList(), setAttribute() {}, removeAttribute() {} },
    chatHeadStatus: { textContent: '' }
  };
  const controller = new AppBootstrapController({
    documentRef: { body: { classList: classList() }, getElementById: id => nodes[id] || null },
    windowRef: {}, getUser: () => ({ id: 'first-login-user' }),
    loadProfile: () => { profileCalls += 1; return new Promise(resolve => { releaseProfile = resolve; }); },
    loadConversations: async () => { conversationCalls += 1; },
    loadSettings: async () => {}, loadChannels: async () => {}
  });
  const first = controller.initialize(), second = controller.initialize();
  await Promise.resolve();
  assert.equal(profileCalls, 1);
  assert.equal(conversationCalls, 1);
  releaseProfile();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(nodes.app.classList.contains('hidden'), false);
});

test('app shell becomes usable after the bounded first-paint wait when Supabase reads are slow', async () => {
  const appClasses = classList(['hidden']);
  const loadingClasses = classList();
  const bodyClasses = classList();
  const nodes = {
    app: { classList: appClasses },
    authScreen: { classList: classList() },
    rimAppLoading: { classList: loadingClasses, setAttribute() {}, removeAttribute() {} },
    chatHeadStatus: { textContent: '' }
  };
  const controller = new AppBootstrapController({
    documentRef: { body: { classList: bodyClasses }, getElementById: id => nodes[id] || null },
    windowRef: {},
    getUser: () => ({ id: 'slow-user' }),
    loadProfile: () => new Promise(() => {}),
    loadConversations: () => new Promise(() => {}),
    loadSettings: async () => {},
    loadChannels: async () => {},
    firstPaintTimeoutMs: 5
  });
  const result = await controller.initialize();
  assert.equal(result.ok, true);
  assert.equal(result.partial, true);
  assert.equal(appClasses.contains('hidden'), false);
  assert.equal(bodyClasses.contains('rim-app-ready'), true);
  assert.equal(loadingClasses.contains('hidden'), true);
});


test('dispose prevents an in-flight bootstrap from revealing the application and blocks later starts', async () => {
  let releaseConversations;
  const appClasses = classList(['hidden']);
  const bodyClasses = classList();
  const loadingClasses = classList();
  const nodes = {
    app: { classList: appClasses },
    authScreen: { classList: classList() },
    rimAppLoading: { classList: loadingClasses, setAttribute() {}, removeAttribute() {} }
  };
  const controller = new AppBootstrapController({
    documentRef: { body: { classList: bodyClasses }, getElementById: id => nodes[id] || null },
    windowRef: {},
    getUser: () => ({ id: 'u1' }),
    loadProfile: async () => {},
    loadConversations: () => new Promise(resolve => { releaseConversations = resolve; })
  });
  const pending = controller.initialize();
  await Promise.resolve();
  controller.dispose();
  releaseConversations();
  const result = await pending;
  assert.deepEqual(result, { ok: false, reason: 'disposed' });
  assert.equal(appClasses.contains('hidden'), true);
  assert.equal(bodyClasses.contains('rim-app-ready'), false);
  assert.deepEqual(await controller.initialize(), { ok: false, reason: 'disposed' });
});


test('secondary hydration cannot block a new account bootstrap or report stale failures', async () => {
  let user = { id: 'u1' };
  let releaseOldSettings;
  let profileCalls = 0;
  let settingsCalls = 0;
  const warnings = [];
  const nodes = {
    app: { classList: classList(['hidden']) },
    authScreen: { classList: classList() },
    rimAppLoading: { classList: classList(), setAttribute() {}, removeAttribute() {} },
    chatHeadStatus: { textContent: '' }
  };
  const controller = new AppBootstrapController({
    documentRef: { body: { classList: classList() }, getElementById: id => nodes[id] || null },
    windowRef: {},
    getUser: () => user,
    loadProfile: async () => { profileCalls += 1; },
    loadConversations: async () => {},
    loadSettings: () => {
      settingsCalls += 1;
      if (settingsCalls === 1) return new Promise((resolve, reject) => { releaseOldSettings = reject; });
      return Promise.resolve();
    },
    loadChannels: async () => {},
    logger: { warn: (...args) => warnings.push(args) }
  });

  const first = await controller.initialize();
  assert.equal(first.ok, true);
  assert.equal(settingsCalls, 1);

  user = { id: 'u2' };
  const second = await controller.initialize();
  assert.equal(second.ok, true);
  assert.equal(second.userId, 'u2');
  assert.equal(profileCalls, 2);
  assert.equal(settingsCalls, 2);

  releaseOldSettings(new Error('stale account settings failure'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(warnings.some(([event]) => event === 'app.bootstrap.background_section.failed'), false);
  controller.dispose();
});
