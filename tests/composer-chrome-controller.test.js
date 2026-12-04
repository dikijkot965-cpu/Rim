import test from 'node:test';
import assert from 'node:assert/strict';
import { ComposerChromeController } from '../src/application/composer-chrome-controller.js';

test('Enter does not submit while an input method editor is composing text', () => {
  let sends = 0;
  let prevented = 0;
  const controller = new ComposerChromeController({ sendMessage: () => { sends += 1; } });
  controller.messageKeydown({ key: 'Enter', isComposing: true, preventDefault() { prevented += 1; } });
  controller.messageKeydown({ key: 'Enter', keyCode: 229, preventDefault() { prevented += 1; } });
  assert.equal(sends, 0);
  assert.equal(prevented, 0);
});

test('Enter sends once, while Shift+Enter remains a newline', async () => {
  let sends = 0;
  let prevented = 0;
  const controller = new ComposerChromeController({ sendMessage: async () => { sends += 1; } });
  controller.messageKeydown({ key: 'Enter', shiftKey: true, preventDefault() { prevented += 1; } });
  controller.messageKeydown({ key: 'Enter', shiftKey: false, preventDefault() { prevented += 1; } });
  await Promise.resolve();
  assert.equal(sends, 1);
  assert.equal(prevented, 1);
});

test('rejected asynchronous send is reported instead of becoming an unhandled rejection', async () => {
  const warnings = [];
  const notices = [];
  const controller = new ComposerChromeController({
    sendMessage: async () => { throw new Error('network unavailable'); },
    notify: message => notices.push(message),
    logger: { warn: (...args) => warnings.push(args) }
  });
  controller.messageKeydown({ key: 'Enter', preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warnings.length, 1);
  assert.match(notices.join(' '), /network unavailable/);
});

test('attachment sheet closes through delegated controls without inline event handlers', () => {
  let listener;
  let removed = 0;
  let appended = null;
  const sheet = {
    setAttribute() {},
    addEventListener(type, callback) { if (type === 'click') listener = callback; },
    remove() { removed += 1; }
  };
  const doc = {
    getElementById() { return null; },
    createElement() { return sheet; },
    body: { appendChild(node) { appended = node; } }
  };
  const controller = new ComposerChromeController({ documentRef: doc, windowRef: {} });
  controller.openAttachSheet();
  assert.equal(appended, sheet);
  assert.match(sheet.innerHTML, /data-rim-attach="close"/);
  assert.doesNotMatch(sheet.innerHTML, /onclick\s*=/i);
  listener({ target: { closest: () => ({ getAttribute: () => 'close' }) } });
  assert.equal(removed, 1);
});
