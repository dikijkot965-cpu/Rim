import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConnectionStatus, CONNECTION } from '../src/domain/connection.js';
import { ConnectionStatusController } from '../src/application/connection-status-controller.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('connection status labels and offline precedence', () => {
  assert.equal(resolveConnectionStatus({ online: true }).status, CONNECTION.ONLINE);
  assert.equal(resolveConnectionStatus({ online: false }).status, CONNECTION.OFFLINE);
  assert.equal(resolveConnectionStatus({ online: true, reconnecting: true }).status, CONNECTION.RECONNECTING);
  assert.equal(resolveConnectionStatus({ online: false, reconnecting: true }).status, CONNECTION.OFFLINE);
  assert.equal(resolveConnectionStatus({ online: null }).status, CONNECTION.UNKNOWN);
});

test('controller writes chat head status and does not infer online when navigator is unavailable', () => {
  const el = { textContent: '', dataset: {} };
  const doc = { getElementById: id => id === 'chatHeadStatus' ? el : null };
  const win = { navigator: { onLine: false }, addEventListener() {}, removeEventListener() {} };
  const controller = new ConnectionStatusController({ documentRef: doc, windowRef: win });
  const snap = controller.refresh();
  assert.equal(snap.status, CONNECTION.OFFLINE);
  assert.match(el.textContent, /Нет сети/);
  assert.equal(el.dataset.rimConnection, CONNECTION.OFFLINE);
  controller.dispose();

  const unknown = new ConnectionStatusController({
    documentRef: doc,
    windowRef: { addEventListener() {}, removeEventListener() {} }
  });
  assert.equal(unknown.refresh().status, CONNECTION.UNKNOWN);
  unknown.dispose();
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

test('shell binds connection status owner', () => {
  const shell = readFileSync(join(root, 'src/composition/shell-surface.js'), 'utf8');
  assert.match(shell, /ConnectionStatusController/);
  assert.match(shell, /__RIM_CONNECTION_STATUS_OWNED/);
});
