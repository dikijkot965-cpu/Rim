import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PinnedMessagesController } from '../src/application/pinned-messages-controller.js';

function makeClient(pins = [], error = null) {
  return {
    from(table) {
      assert.equal(table, 'message_pins');
      return {
        select() {
          return {
            eq() {
              return {
                eq() {
                  return {
                    order() {
                      return Promise.resolve({ data: pins, error });
                    }
                  };
                }
              };
            }
          };
        }
      };
    }
  };
}

test('open rejects without active conversation', async () => {
  const ctrl = new PinnedMessagesController({
    client: makeClient(),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => null,
    showModal: () => {}
  });
  const result = await ctrl.open();
  assert.equal(result.ok, false);
});

test('open rejects without user', async () => {
  const ctrl = new PinnedMessagesController({
    client: makeClient(),
    getUser: () => null,
    getActiveConversation: () => ({ id: 'c1' }),
    showModal: () => {}
  });
  const result = await ctrl.open();
  assert.equal(result.ok, false);
});

test('open renders empty state', async () => {
  let modalHtml = '';
  const ctrl = new PinnedMessagesController({
    client: makeClient([]),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    showModal: html => { modalHtml = html; }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.equal(result.value.count, 0);
  assert.match(modalHtml, /Нет закреплённых сообщений/);
  assert.match(modalHtml, /📌 Закреплённые сообщения/);
});

test('open renders pinned bodies and actions', async () => {
  let modalHtml = '';
  const pins = [
    {
      message_id: 'm1',
      created_at: '2026-01-01',
      chat_messages: { id: 'm1', body: 'Важное', sticker_id: null }
    },
    {
      message_id: 'm2',
      created_at: '2026-01-02',
      chat_messages: { id: 'm2', body: null, sticker_id: 'sticker_42' }
    }
  ];
  const ctrl = new PinnedMessagesController({
    client: makeClient(pins),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    showModal: html => { modalHtml = html; }
  });
  const result = await ctrl.open();
  assert.equal(result.ok, true);
  assert.equal(result.value.count, 2);
  assert.match(modalHtml, /Важное/);
  assert.match(modalHtml, /sticker_42/);
  assert.match(modalHtml, /data-rim-pinned-action="jump" data-message-id="m1"/);
  assert.match(modalHtml, /data-rim-pinned-action="unpin" data-message-id="m1"/);
});

test('open surfaces load error via featureError', async () => {
  let called = null;
  const ctrl = new PinnedMessagesController({
    client: makeClient([], new Error('db down')),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    featureError: (msg, err) => { called = { msg, err }; },
    showModal: () => {}
  });
  const result = await ctrl.open();
  assert.equal(result.ok, false);
  assert.equal(called?.msg, 'Не удалось загрузить закреплённое');
});

test('pinned message actions dispatch opaque IDs through data attributes', async () => {
  const hostileId = 'm1\"><img src=x>';
  let html = ''; let clickHandler = null; let jumped = null; let unpinned = null; let refreshed = 0; let closed = 0;
  const root = { addEventListener(type, handler) { if (type === 'click') clickHandler = handler; } };
  const document = { getElementById: id => id === 'modalRoot' ? root : null };
  const ctrl = new PinnedMessagesController({
    client: makeClient([{ message_id: hostileId, chat_messages: { body: 'Important' } }]),
    getUser: () => ({ id: 'u1' }), getActiveConversation: () => ({ id: 'c1' }),
    showModal: value => { html = value; },
    windowRef: { document, jumpToMessage: id => { jumped = id; }, unpinMessage: id => { unpinned = id; }, openPinnedMessages: () => { refreshed += 1; }, closeModal: () => { closed += 1; } }
  });
  await ctrl.open();
  assert.doesNotMatch(html, /\sonclick\s*=/i);
  assert.match(html, /data-message-id="m1&quot;&gt;&lt;img src=x&gt;"/);
  const dispatch = action => clickHandler({ target: { closest: selector => selector === '[data-rim-pinned-action]' ? { dataset: { rimPinnedAction: action, messageId: hostileId } } : null } });
  dispatch('jump'); await dispatch('unpin'); await dispatch('close');
  assert.equal(jumped, hostileId); assert.equal(unpinned, hostileId); assert.equal(refreshed, 1); assert.equal(closed, 1);
});

test('compact banner shows the latest pinned message and jumps to its source', async () => {
  let inserted = null;
  let jumped = null;
  const messagesNode = { parentNode: { insertBefore(node, before) { inserted = { node, before }; } } };
  const doc = {
    getElementById(id) { return id === 'messages' ? messagesNode : null; },
    createElement() {
      const node = {
        dataset: {}, children: [], listeners: {},
        setAttribute() {},
        append(...items) { this.children.push(...items); },
        addEventListener(type, handler) { this.listeners[type] = handler; },
        querySelector(selector) { return selector === '[data-rim-pinned-preview]' ? this.preview : null; },
        remove() { this.removed = true; }
      };
      return node;
    }
  };
  const client = {
    from(table) {
      assert.equal(table, 'message_pins');
      const query = {
        select() { return query; }, eq() { return query; }, order() { return query; }, limit() { return query; },
        maybeSingle: async () => ({ data: { message_id: 'm-latest', chat_messages: { body: 'Основное сообщение' } }, error: null })
      };
      return query;
    }
  };
  const ctrl = new PinnedMessagesController({
    client, getUser: () => ({ id: 'u1' }), getActiveConversation: () => ({ id: 'c1' }),
    documentRef: doc, windowRef: { jumpToMessage: id => { jumped = id; } }
  });
  const result = await ctrl.renderCompactBanner({ force: true });
  assert.equal(result.ok, true);
  assert.equal(inserted.before, messagesNode);
  assert.equal(inserted.node.id, 'rimPinnedMessageBanner');
  assert.equal(inserted.node.children[1].children[0].textContent, 'Закреплённое сообщение');
  assert.equal(inserted.node.children[1].children[1].textContent, 'Основное сообщение');
  inserted.node.listeners.click();
  assert.equal(jumped, 'm-latest');
});


test('open discards stale results after the account changes', async () => {
  let release;
  let currentUser = { id: 'u1' };
  let modalHtml = '';
  const client = {
    from() {
      const query = { select() { return query; }, eq() { return query; }, order() { return new Promise(resolve => { release = resolve; }); } };
      return query;
    }
  };
  const ctrl = new PinnedMessagesController({
    client, getUser: () => currentUser, getActiveConversation: () => ({ id: 'c1' }),
    showModal: html => { modalHtml = html; }
  });
  const pending = ctrl.open();
  await Promise.resolve();
  currentUser = { id: 'u2' };
  release({ data: [{ message_id: 'm1', chat_messages: { body: 'old account pin' } }], error: null });
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.value.stale, true);
  assert.equal(modalHtml, '');
});

test('compact banner discards stale results after the account changes', async () => {
  let release;
  let currentUser = { id: 'u1' };
  let inserted = 0;
  const messagesNode = { parentNode: { insertBefore() { inserted += 1; } } };
  const documentRef = {
    getElementById: id => id === 'messages' ? messagesNode : null,
    createElement: () => ({ dataset: {}, setAttribute() {}, append() {}, addEventListener() {} })
  };
  const client = {
    from() {
      const query = { select() { return query; }, eq() { return query; }, order() { return query; }, limit() { return query; }, maybeSingle() { return new Promise(resolve => { release = resolve; }); } };
      return query;
    }
  };
  const ctrl = new PinnedMessagesController({
    client, getUser: () => currentUser, getActiveConversation: () => ({ id: 'c1' }), documentRef
  });
  const pending = ctrl.renderCompactBanner({ force: true });
  await Promise.resolve();
  currentUser = { id: 'u2' };
  release({ data: { message_id: 'm1', chat_messages: { body: 'old account pin' } }, error: null });
  const result = await pending;
  assert.equal(result.ok, true);
  assert.equal(result.value.stale, true);
  assert.equal(inserted, 0);
});

test('pinned modal listeners are idempotent and disposable', async () => {
  const listeners = new Map();
  const root = {
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type, handler) { if (listeners.get(type) === handler) listeners.delete(type); }
  };
  const documentRef = { getElementById: id => id === 'modalRoot' ? root : null };
  const ctrl = new PinnedMessagesController({
    client: makeClient([]), getUser: () => ({ id: 'u1' }), getActiveConversation: () => ({ id: 'c1' }),
    documentRef, showModal: () => {}
  });
  await ctrl.open();
  await ctrl.open();
  assert.equal(listeners.size, 1);
  assert.equal(typeof listeners.get('click'), 'function');
  ctrl.dispose();
  assert.equal(listeners.size, 0);
});

test('pinned modal awaits injected unpin persistence before reopening', async () => {
  const order = [];
  let clickHandler = null;
  const root = {
    addEventListener(type, handler) { if (type === 'click') clickHandler = handler; },
    removeEventListener() {}
  };
  const documentRef = { getElementById: id => id === 'modalRoot' ? root : null };
  const ctrl = new PinnedMessagesController({
    client: makeClient([]),
    getUser: () => ({ id: 'u1' }),
    getActiveConversation: () => ({ id: 'c1' }),
    documentRef,
    showModal: () => {},
    unpinMessage: async id => {
      order.push('delete-start:' + id);
      await Promise.resolve();
      order.push('delete-complete');
      return { ok: true };
    }
  });
  await ctrl.open();
  ctrl.renderCompactBanner = async () => {
    order.push('banner-refresh');
    return { ok: true, value: { visible: false } };
  };
  ctrl.open = async () => {
    order.push('modal-reopen');
    return { ok: true, value: { conversationId: 'c1', count: 0 } };
  };

  await clickHandler({
    target: {
      closest: selector => selector === '[data-rim-pinned-action]'
        ? { dataset: { rimPinnedAction: 'unpin', messageId: 'm1' } }
        : null
    }
  });

  assert.deepEqual(order, [
    'delete-start:m1',
    'delete-complete',
    'banner-refresh',
    'modal-reopen'
  ]);
});
