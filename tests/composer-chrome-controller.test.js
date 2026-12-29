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


test('composer resize batches input events and caps growth at the visible design height', () => {
  const frames = [];
  const windowRef = { requestAnimationFrame(callback) { frames.push(callback); return frames.length; } };
  const input = { style: { height: '40px', overflowY: 'hidden' }, scrollHeight: 188 };
  const controller = new ComposerChromeController({ documentRef: { getElementById: () => input }, windowRef });
  controller.resizeComposer(input);
  controller.resizeComposer(input);
  controller.resizeComposer(input);
  assert.equal(frames.length, 1, 'multiple keystrokes in one frame should schedule one measurement');
  frames.shift()();
  assert.equal(input.style.height, '120px');
  assert.equal(input.style.overflowY, 'auto');

  input.scrollHeight = 52;
  controller.resizeComposer(input);
  frames.shift()();
  assert.equal(input.style.height, '52px');
  assert.equal(input.style.overflowY, 'hidden');
  controller.dispose();
});

test('composer resize falls back to a synchronous measurement without requestAnimationFrame', () => {
  const input = { style: { height: '40px' }, scrollHeight: 76 };
  const controller = new ComposerChromeController({ documentRef: { getElementById: () => input }, windowRef: {} });
  controller.resizeComposer(input);
  assert.equal(input.style.height, '76px');
});


test('Enter send restores composer focus so the mobile keyboard stays available', async () => {
  let focused = 0;
  const input = {
    dataset: {}, style: { height: '40px' }, scrollHeight: 40,
    focus(options) { focused += 1; this.lastFocusOptions = options; }
  };
  const documentRef = { activeElement: input, getElementById: id => id === 'messageInput' ? input : null };
  const controller = new ComposerChromeController({
    documentRef, windowRef: {},
    sendMessage: async () => {}
  });
  controller.messageKeydown({ key: 'Enter', preventDefault() {} });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(focused, 1);
  assert.deepEqual(input.lastFocusOptions, { preventScroll: true });
});

test('send-button tap restores focus only when the composer owned focus before the tap', () => {
  const frames = [];
  const handlers = {};
  let focused = 0;
  const input = {
    dataset: {}, style: { height: '40px' }, scrollHeight: 40,
    addEventListener() {},
    focus(options) { focused += 1; this.lastFocusOptions = options; }
  };
  const button = {
    dataset: {},
    addEventListener(type, handler) { handlers[type] = handler; }
  };
  const documentRef = {
    activeElement: input,
    getElementById: id => id === 'messageInput' ? input : null,
    querySelector: selector => selector === '.send-btn' ? button : null
  };
  const windowRef = { requestAnimationFrame(callback) { frames.push(callback); return frames.length; } };
  const controller = new ComposerChromeController({ documentRef, windowRef });
  controller.installDomHooks();
  // Flush the initial textarea resize frame before measuring the send frame.
  frames.splice(0).forEach(callback => callback());

  handlers.pointerdown();
  documentRef.activeElement = button;
  handlers.click();
  assert.equal(frames.length, 1);
  frames.shift()();
  assert.equal(focused, 1);
  assert.deepEqual(input.lastFocusOptions, { preventScroll: true });
  // Focus restoration requests one coalesced textarea measurement frame.
  frames.splice(0).forEach(callback => callback());

  documentRef.activeElement = null;
  handlers.pointerdown();
  handlers.click();
  assert.equal(frames.length, 0, 'a send tap should not open the keyboard if the composer was not active');
});

test('composer lifecycle hooks are safe before the document and window exist', () => {
  const controller = new ComposerChromeController({ documentRef: undefined, windowRef: undefined });
  assert.doesNotThrow(() => controller.installDomHooks());
  assert.doesNotThrow(() => controller.bindGlobals());
  assert.doesNotThrow(() => controller.openAttachSheet());
  assert.doesNotThrow(() => controller.resizeComposer());
});

test('composer hook installation can be retried after controls mount', () => {
  const elements = {};
  const listeners = [];
  const doc = {
    getElementById: id => elements[id] || null,
    querySelector: () => null
  };
  const controller = new ComposerChromeController({ documentRef: doc, windowRef: {} });
  controller.installDomHooks();
  const attach = {
    dataset: {},
    addEventListener(type, handler) { listeners.push({ type, handler }); }
  };
  elements.rimAttachBtn = attach;
  controller.installDomHooks();
  controller.installDomHooks();
  assert.equal(listeners.filter(item => item.type === 'click').length, 1);
  assert.equal(attach.dataset.rimAttachClickBound, '1');
});
