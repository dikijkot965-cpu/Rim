import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConnectionStatus, CONNECTION } from '../src/domain/connection.js';
import { ConnectionStatusController } from '../src/application/connection-status-controller.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('connection status labels', () => {
  assert.equal(resolveConnectionStatus({ online: true }).status, CONNECTION.ONLINE);
  assert.equal(resolveConnectionStatus({ online: false }).status, CONNECTION.OFFLINE);
  assert.equal(resolveConnectionStatus({ online: true, reconnecting: true }).status, CONNECTION.RECONNECTING);
});

test('controller writes chat head status', () => {
  const el = { textContent: '', dataset: {} };
  const doc = { getElementById: (id) => id === 'chatHeadStatus' ? el : null };
  const win = {
    navigator: { onLine: false },
    addEventListener() {},
    removeEventListener() {}
  };
  const c = new ConnectionStatusController({ documentRef: doc, windowRef: win });
  const snap = c.refresh();
  assert.equal(snap.status, CONNECTION.OFFLINE);
  assert.match(el.textContent, /Нет сети/);
  assert.equal(el.dataset.rimConnection, CONNECTION.OFFLINE);
});

test('shell binds connection status owner', () => {
  const shell = readFileSync(join(root, 'src/composition/shell-surface.js'), 'utf8');
  assert.match(shell, /ConnectionStatusController/);
  assert.match(shell, /__RIM_CONNECTION_STATUS_OWNED/);
});

test('offline state takes precedence over a stale reconnecting flag', () => {
  assert.equal(resolveConnectionStatus({ online: false, reconnecting: true }).status, CONNECTION.OFFLINE);
  assert.equal(resolveConnectionStatus({ online: null }).status, CONNECTION.UNKNOWN);
});

test('controller does not infer online when navigator connectivity is unavailable', () => {
  const el = { textContent: '', dataset: {} };
  const doc = { getElementById: id => id === 'chatHeadStatus' ? el : null };
  const win = { addEventListener() {}, removeEventListener() {} };
  const controller = new ConnectionStatusController({ documentRef: doc, windowRef: win });
  assert.equal(controller.refresh().status, CONNECTION.UNKNOWN);
  controller.dispose();
});

test('controller binds browser events once and releases them on dispose', () => {
  const listeners = new Map();
  const removed = [];
  const win = {
    navigator: { onLine: true },
    addEventListener: (name, callback) => listeners.set(name, callback),
    removeEventListener: (name, callback) => removed.push([name, callback])
  };
  const controller = new ConnectionStatusController({ documentRef: null, windowRef: win });
  controller.bind();
  controller.bind();
  assert.equal(listeners.size, 2);
  controller.dispose();
  controller.dispose();
  assert.equal(removed.length, 2);
});


test('connection remains reconnecting after network recovery until transport confirms subscription', () => {
  const handlers = new Map();
  const element = { textContent: '', dataset: {} };
  const windowRef = {
    navigator: { onLine: true },
    addEventListener(name, handler) { handlers.set(name, handler); },
    removeEventListener(name) { handlers.delete(name); }
  };
  const controller = new ConnectionStatusController({
    documentRef: { getElementById: () => element },
    windowRef
  });
  controller.bind();
  windowRef.navigator.onLine = false;
  handlers.get('offline')();
  assert.equal(controller.refresh().status, CONNECTION.OFFLINE);
  windowRef.navigator.onLine = true;
  handlers.get('online')();
  assert.equal(controller.refresh().status, CONNECTION.RECONNECTING);
  controller.markReconnecting(false);
  assert.equal(controller.refresh().status, CONNECTION.ONLINE);
  controller.dispose();
});
