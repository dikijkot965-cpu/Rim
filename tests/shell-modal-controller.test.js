import test from 'node:test';
import assert from 'node:assert/strict';
import { ShellModalController } from '../src/application/shell-modal-controller.js';

function createHarness() {
  const listeners = new Map();
  const backdrop = {
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type, callback) {
      if (listeners.get(type) === callback) listeners.delete(type);
    }
  };
  const root = {
    innerHTML: '',
    querySelector(selector) { return selector === '.modal-backdrop' ? backdrop : null; }
  };
  const documentRef = { getElementById: id => id === 'modalRoot' ? root : null };
  const windowRef = {};
  return { controller: new ShellModalController({ documentRef, windowRef }), root, backdrop, listeners, windowRef };
}

test('modal backdrop closes only when the backdrop itself is clicked', () => {
  const { controller, root, backdrop, listeners } = createHarness();
  assert.equal(controller.show('<p>Trusted dialog</p>'), true);
  assert.match(root.innerHTML, /Trusted dialog/);
  assert.doesNotMatch(root.innerHTML, /onclick=/i);
  const click = listeners.get('click');
  assert.equal(typeof click, 'function');

  let closed = false;
  controller.close = () => { closed = true; return true; };
  click({ target: {} });
  assert.equal(closed, false);
  click({ target: backdrop });
  assert.equal(closed, true);
});

test('replacing, closing, and disposing a modal detach the previous backdrop listener', () => {
  const { controller, listeners, windowRef } = createHarness();
  controller.show('<p>First</p>');
  const first = listeners.get('click');
  controller.show('<p>Second</p>');
  assert.notEqual(listeners.get('click'), first);
  assert.equal(listeners.size, 1);

  controller.close();
  assert.equal(listeners.size, 0);
  controller.show('<p>Third</p>');
  controller.dispose();
  assert.equal(listeners.size, 0);
  assert.equal(windowRef.showModal, undefined);
  assert.equal(windowRef.closeModal, undefined);
});

test('global modal functions delegate to the controller', () => {
  const { controller, windowRef } = createHarness();
  controller.bindGlobals();
  assert.equal(typeof windowRef.showModal, 'function');
  assert.equal(typeof windowRef.closeModal, 'function');
  assert.equal(windowRef.showModal('<p>Dialog</p>'), true);
  assert.equal(windowRef.closeModal(), true);
});


test('closing a nested modal restores its parent settings shell asynchronously', async () => {
  const { controller, windowRef, root } = createHarness();
  let restored = 0;
  windowRef.__rimSettingsReturn = () => { restored++; };
  controller.show('<p>Nested settings</p>');
  assert.equal(controller.close(), true);
  assert.equal(root.innerHTML, '');
  await new Promise(resolve => queueMicrotask(resolve));
  assert.equal(restored, 1);
  assert.equal(windowRef.__rimSettingsReturn, undefined);
});

test('modal global binding safely no-ops without a browser window', () => {
  const controller = new ShellModalController({ documentRef: undefined, windowRef: null });
  assert.equal(controller.bindGlobals(), false);
  assert.equal(controller.show('<p>Dialog</p>'), false);
  controller.dispose();
});
