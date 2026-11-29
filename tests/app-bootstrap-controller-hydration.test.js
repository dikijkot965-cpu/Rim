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
