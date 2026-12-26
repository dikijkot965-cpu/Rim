import test from 'node:test';
import assert from 'node:assert/strict';
import { ConnectionStatusController } from '../src/application/connection-status-controller.js';

function fixture({ online = true, failAdd = null, failRemove = null } = {}) {
  const listeners = new Map();
  const removals = [];
  const additions = [];
  const element = { textContent: '', dataset: {} };
  const windowRef = {
    navigator: { onLine: online },
    failAdd,
    failRemove,
    addEventListener(type, listener) {
      additions.push(type);
      if (type === this.failAdd) throw new Error('attach failed');
      listeners.set(type, listener);
    },
    removeEventListener(type, listener) {
      removals.push(type);
      if (type === this.failRemove) throw new Error('detach failed');
      if (listeners.get(type) === listener) listeners.delete(type);
    }
  };
  const warnings = [];
  const controller = new ConnectionStatusController({
    documentRef: { getElementById: () => element },
    windowRef,
    logger: { warn: (...args) => warnings.push(args) }
  });
  return { controller, listeners, removals, additions, element, windowRef, warnings };
}

test('connection status reflects offline, reconnecting and confirmed online states', () => {
  const { controller, element, windowRef } = fixture({ online: false });
  assert.equal(controller.refresh().status, 'offline');
  assert.equal(element.dataset.rimConnectionSeverity, 'bad');
  windowRef.navigator.onLine = true;
  assert.equal(controller.refresh().status, 'online');
  controller.markReconnecting();
  assert.equal(controller.refresh().status, 'reconnecting');
  controller.markReconnecting(false);
  assert.equal(element.textContent, 'На связи');
});

test('bind is idempotent and online does not clear a pending realtime recovery state', () => {
  const { controller, listeners } = fixture();
  controller.markReconnecting();
  controller.bind();
  controller.bind();
  assert.equal(listeners.size, 2);
  listeners.get('online')();
  assert.equal(controller.snapshot().reconnecting, true);
  listeners.get('offline')();
  assert.equal(controller.snapshot().reconnecting, true);
  controller.markReconnecting(false);
  assert.equal(controller.snapshot().reconnecting, false);
});

test('failed second listener attachment rolls back the first listener and allows retry', () => {
  const state = fixture({ failAdd: 'offline' });
  assert.equal(state.controller.bind().status, 'online');
  assert.equal(state.controller.bound, false);
  assert.equal(state.listeners.size, 0);
  assert.deepEqual(state.removals, ['online']);
  state.windowRef.addEventListener = function(type, listener) { state.listeners.set(type, listener); };
  state.controller.bind();
  assert.equal(state.controller.bound, true);
  assert.equal(state.listeners.size, 2);
});

test('dispose attempts both listener removals even when the first one throws', () => {
  const state = fixture({ failRemove: 'online' });
  state.controller.bind();
  state.controller.dispose();
  assert.equal(state.controller.bound, false);
  assert.deepEqual(state.removals, ['online', 'offline']);
  assert.equal(state.warnings.filter(item => item[0] === 'connection.dispose.online.failed').length, 1);
  assert.equal(state.listeners.has('offline'), false);
});

test('missing browser event APIs do not create a false bound state', () => {
  const controller = new ConnectionStatusController({ windowRef: {}, documentRef: {} });
  controller.bind();
  assert.equal(controller.bound, false);
});

test('failed rollback remains tracked, blocks duplicate binding and can be cleaned later', () => {
  const state = fixture({ failAdd: 'offline', failRemove: 'online' });
  state.controller.bind();
  assert.equal(state.controller.bound, false);
  assert.equal(state.listeners.has('online'), true);
  state.windowRef.failAdd = null;
  state.controller.bind();
  assert.deepEqual(state.additions, ['online', 'offline']);
  assert.equal(state.listeners.has('online'), true);
  state.windowRef.failRemove = null;
  state.controller.dispose();
  assert.equal(state.listeners.size, 0);
  state.controller.bind();
  assert.equal(state.controller.bound, true);
  assert.deepEqual(state.additions, ['online', 'offline', 'online', 'offline']);
});
