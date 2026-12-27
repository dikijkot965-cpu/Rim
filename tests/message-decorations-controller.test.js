import test from 'node:test';
import assert from 'node:assert/strict';
import { MessageDecorationsController } from '../src/application/message-decorations-controller.js';

test('decorate adds pin and advanced action buttons once', async () => {
  const appended = [];
  const actions = {
    querySelector(sel) {
      return appended.find(node => {
        if (sel === '[data-rim-advanced]') return node.dataset?.rimAdvanced === '1';
        if (sel === '[data-pin-action]') return node.dataset?.pinAction === '1';
        if (sel === '[data-rim-report]') return node.dataset?.rimReport === '1';
        return false;
      }) || null;
    },
    append(node) { appended.push(node); }
  };
  const message = {
    dataset: { id: 'm1' },
    classList: { contains() { return true; } },
    querySelector(sel) { return sel === '.message-actions' ? actions : null; }
  };
  const box = {
    querySelectorAll(sel) { return sel === '.message[data-id]' ? [message] : []; },
    querySelector() { return null; }
  };
  const documentRef = {
    getElementById(id) { return id === 'messages' ? box : null; },
    createElement(tag) {
      return { type: '', dataset: {}, title: '', textContent: '', addEventListener() {}, className: '', innerHTML: '' };
    }
  };
  const controller = new MessageDecorationsController({
    client: { storage: { from() { return { createSignedUrl: async () => ({ data: null, error: null }) }; } } },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [],
    documentRef,
    windowRef: {}
  });
  await controller.decorate(box);
  assert.ok(appended.some(node => node.dataset.pinAction === '1'));
  assert.ok(appended.some(node => node.dataset.rimAdvanced === '1'));
  const count = appended.length;
  await controller.decorate(box);
  assert.equal(appended.length, count);
  controller.dispose();
});

test('decorate paints forward label for hidden sender', async () => {
  const messageEl = {
    dataset: { id: 'm2' },
    classList: { contains() { return false; } },
    firstChild: null,
    querySelector(sel) {
      if (sel === '.message-actions') return {
        querySelector() { return {}; },
        append() {}
      };
      if (sel === '.rim-forward-source') return this._forward || null;
      return null;
    },
    insertBefore(node) { this._forward = node; }
  };
  const box = {
    querySelectorAll(selector) { return selector === '.message[data-id]' ? [messageEl] : []; },
    querySelector(sel) {
      if (sel.includes('m2')) return messageEl;
      return null;
    }
  };
  const documentRef = {
    getElementById() { return box; },
    createElement() { return { className: '', textContent: '' }; }
  };
  const controller = new MessageDecorationsController({
    client: { storage: { from() { return { createSignedUrl: async () => ({ data: null }) }; } } },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => [{ id: 'm2', forwarded_from_message_id: 'x', forwarded_hide_sender: true }],
    documentRef,
    windowRef: {}
  });
  await controller.decorate(box);
  assert.equal(messageEl._forward.textContent, 'Пересланное сообщение');
  controller.dispose();
});


test('reaction listener is rebound when the message root changes to an empty list', async () => {
  const listeners = root => {
    const handlers = new Map();
    return {
      handlers,
      querySelectorAll() { return []; },
      addEventListener(type, handler) { handlers.set(type, handler); },
      removeEventListener(type, handler) {
        if (handlers.get(type) === handler) handlers.delete(type);
      }
    };
  };
  let messages = [{ id: 'm1' }];
  const controller = new MessageDecorationsController({
    client: {
      from() {
        return {
          select() { return this; },
          in() { return Promise.resolve({ data: [], error: null }); }
        };
      }
    },
    getUser: () => ({ id: 'u1' }),
    getMessages: () => messages,
    documentRef: null,
    windowRef: {}
  });
  const firstRoot = listeners();
  const secondRoot = listeners();

  await controller.decorate(firstRoot);
  assert.equal(firstRoot.handlers.has('click'), true);

  messages = [];
  await controller.decorate(secondRoot);
  assert.equal(firstRoot.handlers.has('click'), false);
  assert.equal(secondRoot.handlers.has('click'), true);

  controller.dispose();
  assert.equal(secondRoot.handlers.has('click'), false);
});

test('late signed attachment URLs are discarded after the active account changes', async () => {
  let userId = 'u1';
  let resolveSignedUrl;
  const signedUrlPromise = new Promise(resolve => { resolveSignedUrl = resolve; });
  const inserted = [];
  const message = {
    dataset: { id: 'm1' },
    querySelector() { return null; },
    append(node) { inserted.push(node); },
    insertBefore(node) { inserted.push(node); }
  };
  const root = {
    querySelectorAll(selector) {
      return selector === '.message[data-id]' ? [message] : [];
    },
    addEventListener() {},
    removeEventListener() {}
  };
  const controller = new MessageDecorationsController({
    client: {
      storage: {
        from() {
          return { createSignedUrl: () => signedUrlPromise };
        }
      }
    },
    getUser: () => ({ id: userId }),
    getMessages: () => [{ id: 'm1', attachment_path: 'u1/private/file.jpg', attachment_name: 'file.jpg' }],
    documentRef: { createElement: () => ({ className: '', innerHTML: '' }) },
    windowRef: {}
  });

  const decorating = controller.decorate(root);
  await Promise.resolve();
  userId = 'u2';
  resolveSignedUrl({ data: { signedUrl: 'https://storage.example.test/signed-file' }, error: null });
  await decorating;

  assert.equal(inserted.length, 0);
  controller.dispose();
});

test('late reaction results from a previous account are not painted', async () => {
  let userId = 'u1';
  let resolveReactions;
  const reactionPromise = new Promise(resolve => { resolveReactions = resolve; });
  const appended = [];
  const message = {
    dataset: { id: 'm1' },
    querySelector() { return null; },
    append(node) { appended.push(node); }
  };
  const root = {
    querySelectorAll(selector) {
      if (selector === '.message[data-id]') return [message];
      return [];
    },
    addEventListener() {},
    removeEventListener() {}
  };
  const query = {
    select() { return this; },
    in() { return reactionPromise; }
  };
  const controller = new MessageDecorationsController({
    client: { from: () => query },
    getUser: () => ({ id: userId }),
    getMessages: () => [{ id: 'm1' }],
    documentRef: { createElement: () => ({ className: '', setAttribute() {}, innerHTML: '' }) },
    windowRef: {}
  });

  const decorating = controller.decorate(root);
  userId = 'u2';
  resolveReactions({
    data: [{ message_id: 'm1', user_id: 'u1', emoji: '👍' }],
    error: null
  });
  await decorating;

  assert.equal(appended.length, 0);
  controller.dispose();
});
