import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationListController } from '../src/application/conversation-list-controller.js';

class FakeNode {
  constructor(className = '') {
    this.className = className;
    this.dataset = {};
    this.children = [];
    this.textContent = '';
    this.attributes = {};
    this.isConnected = true;
    this.style = {};
    this.innerHTML = '';
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  setAttribute(name, value) { this.attributes[name] = value; }
  querySelector(selector) { return this.children.find(child => child.selector === selector) || null; }
  replaceChildren(...children) { this.children = children; }
  append(child) { this.children.push(child); }
  remove() { this.removed = true; }
  addEventListener() {}
}

test('conversation list resolves peers in one batch and updates visible identity', async () => {
  const name1 = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview1 = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const avatar1 = Object.assign(new FakeNode(), { selector: '.avatar' });
  const row1 = new FakeNode(); row1.dataset.conversationId = 'c1'; row1.children = [name1, preview1, avatar1];
  const name2 = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview2 = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const avatar2 = Object.assign(new FakeNode(), { selector: '.avatar' });
  const row2 = new FakeNode(); row2.children = [name2, preview2, avatar2]; row2.dataset.conversationId = 'c2';
  const list = { querySelectorAll: () => [row1, row2] };
  const documentRef = {
    getElementById: id => id === 'chatList' ? list : null,
    createElement: tag => Object.assign(new FakeNode(), { tagName: tag })
  };
  const chats = [{ id: 'c1', type: 'direct' }, { id: 'c2', type: 'direct' }];
  let batchCalls = 0;
  const controller = new ConversationListController({
    repository: {
      async getDirectPeers(ids, userId) {
        batchCalls++;
        assert.deepEqual(ids, ['c1', 'c2']);
        assert.equal(userId, 'me');
        return { ok: true, value: {
          c1: { id: 'peer1', display_name: 'Анна', username: 'anna' },
          c2: { id: 'peer2', username: 'boris' }
        } };
      }
    },
    getConversations: () => chats,
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef
  });

  await controller.refresh();
  assert.equal(batchCalls, 1);
  assert.equal(name1.textContent, 'Анна');
  assert.equal(preview1.textContent, '@anna');
  assert.equal(avatar1.textContent, 'А');
  assert.equal(name2.textContent, 'boris');
  assert.equal(preview2.textContent, '@boris');
  assert.equal(avatar2.textContent, 'B');
});

test('conversation id parser accepts only the delegated data attribute contract', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => null, avatarUrlFor: async () => null,
    documentRef: {}
  });
  const node = new FakeNode();
  node.attributes.onclick = "openConversation('legacy-id')";
  assert.equal(controller.conversationIdFromNode(node), null, 'inline onclick parsing is retired');
  node.dataset.conversationId = 'data-id';
  assert.equal(controller.conversationIdFromNode(node), 'data-id');
});


test('conversation list displays the latest message preview supplied by the realtime projection', async () => {
  const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const row = new FakeNode(); row.children = [name, preview]; row.dataset.conversationId = 'c1';
  const list = { querySelectorAll: () => [row] };
  const controller = new ConversationListController({
    repository: {},
    getConversations: () => [{ id: 'c1', type: 'group', title: 'Экспедиционная группа', _rimLastMessagePreview: '  Новая   публикация   группы  ' }],
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: () => list }
  });
  await controller.refresh();
  assert.equal(name.textContent, 'Экспедиционная группа');
  assert.equal(preview.textContent, 'Новая публикация группы');
});


test('conversation list renders unread badge using the existing feature-count class', async () => {
  const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const row = new FakeNode(); row.children = [name]; row.dataset.conversationId = 'c1';
  const list = { querySelectorAll: () => [row] };
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [{ id: 'c1', type: 'group', title: 'Группа', _rimUnreadCount: 124 }],
    getUser: () => ({ id: 'me' }), avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: { getElementById: () => list, createElement: () => new FakeNode() }
  });
  await controller.refresh();
  const badge = name.children.find(child => child.className === 'feature-count');
  assert.ok(badge);
  assert.equal(badge.textContent, '99+');
});

test('Favorites is always pinned at the top of the chat list', () => {
  const children = [];
  const list = {
    firstChild: null,
    querySelectorAll: selector => selector.includes('rimFavoritesRow')
      ? children.filter(node => node.id === 'rimFavoritesRow' || node.id === 'rimFavoritesRowStable')
      : [],
    prepend(node) { children.unshift(node); this.firstChild = children[0] || null; },
    appendChild(node) { children.push(node); },
    insertBefore(node) { children.unshift(node); this.firstChild = children[0] || null; }
  };
  const controller = new ConversationListController({
    repository: {},
    getConversations: () => [],
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: id => id === 'chatList' ? list : null, createElement: () => new FakeNode() }
  });
  controller.ensureFavoritesRow();
  assert.equal(children[0].id, 'rimFavoritesRow');
  assert.match(children[0].innerHTML, /Избранное/);
});


test('paintList reconciles keyed rows in place and preserves Favorites node identity', () => {
  class DomNode {
    constructor(tagName = 'div') {
      this.tagName = tagName;
      this.childrenNodes = [];
      this.parentNode = null;
      this.dataset = {};
      this.attributes = {};
      this.className = '';
      this.textContent = '';
      this.innerHTML = '';
      this.listeners = {};
    }
    get children() {
      const nodes = this.childrenNodes;
      return { length: nodes.length, [Symbol.iterator]: function* () { yield* nodes; } };
    }
    get firstChild() { return this.childrenNodes[0] || null; }
    get nextSibling() { const siblings = this.parentNode?.childrenNodes || []; return siblings[siblings.indexOf(this) + 1] || null; }
    append(...nodes) { for (const node of nodes) this.appendChild(node); }
    appendChild(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
      this.childrenNodes.push(node);
      node.parentNode = this;
      return node;
    }
    prepend(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
      this.childrenNodes.unshift(node);
      node.parentNode = this;
    }
    insertBefore(node, before) {
      if (node.parentNode) node.parentNode.removeChild(node);
      const index = before ? this.childrenNodes.indexOf(before) : -1;
      if (index < 0) this.childrenNodes.push(node);
      else this.childrenNodes.splice(index, 0, node);
      node.parentNode = this;
    }
    removeChild(node) {
      const index = this.childrenNodes.indexOf(node);
      if (index >= 0) this.childrenNodes.splice(index, 1);
      node.parentNode = null;
      return node;
    }
    remove() { this.parentNode?.removeChild(this); }
    setAttribute(name, value) { this.attributes[name] = String(value); }
    getAttribute(name) { return this.attributes[name] ?? null; }
    addEventListener(name, handler) { this.listeners[name] = handler; }
    contains(node) { return node === this || this.childrenNodes.some(child => child.contains?.(node)); }
    querySelector(selector) {
      for (const child of this.childrenNodes) {
        if (selector === '.empty-state' && child.className === 'empty-state') return child;
        if (selector === '.chat-item-name' && child.className === 'chat-item-name') return child;
        if (selector === '.chat-item-preview' && child.className === 'chat-item-preview') return child;
        const nested = child.querySelector?.(selector);
        if (nested) return nested;
      }
      return null;
    }
    querySelectorAll(selector) {
      if (selector.includes('rimFavoritesRow')) return this.childrenNodes.filter(node => node.id === 'rimFavoritesRow' || node.id === 'rimFavoritesRowStable');
      if (selector === '.chat-item') return this.childrenNodes.filter(node => node.className.includes('chat-item'));
      return [];
    }
  }

  const list = new DomNode('div');
  const documentRef = { getElementById: id => id === 'chatList' ? list : null, createElement: tag => new DomNode(tag) };
  let rows = [
    { id: 'c1', type: 'direct', title: 'Анна', other_profile: { id: 'p1', display_name: 'Анна' } },
    { id: 'c2', type: 'group', title: 'Экспедиция' }
  ];
  let activeId = 'c1';
  const controller = new ConversationListController({
    repository: {}, getConversations: () => rows, getUser: () => ({ id: 'me' }),
    getActiveConversation: () => ({ id: activeId }), avatarUrlFor: async () => null,
    logger: { warn() {} }, documentRef, windowRef: {}
  });

  controller.paintList();
  const first = list.childrenNodes.find(node => node.dataset.conversationId === 'c1');
  const favorites = list.childrenNodes.find(node => node.id === 'rimFavoritesRow');
  assert.ok(first);
  assert.ok(favorites);

  rows = [
    { id: 'c2', type: 'group', title: 'Экспедиция', _rimLastMessagePreview: 'Новое сообщение' },
    { id: 'c1', type: 'direct', title: 'Анна', other_profile: { id: 'p1', display_name: 'Анна' } }
  ];
  activeId = 'c2';
  controller.paintList();

  assert.equal(list.childrenNodes.find(node => node.dataset.conversationId === 'c1'), first);
  assert.equal(list.childrenNodes[0], favorites);
  assert.equal(list.childrenNodes[1].dataset.conversationId, 'c2');
  assert.equal(list.childrenNodes[1].className, 'chat-item active');
  assert.equal(list.childrenNodes[1].querySelector('.chat-item-preview').textContent, 'Новое сообщение');
});


test('conversation list load does not wait for background peer enrichment', async () => {
  let finishRefresh;
  let stored = [];
  const controller = new ConversationListController({
    repository: { async listForUser() { return { ok: true, value: [{ id: 'c1', type: 'group', title: 'Группа' }] }; } },
    getConversations: () => stored,
    setConversations: rows => { stored = rows; },
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: () => null },
    windowRef: { renderConversationList() { throw new Error('legacy renderer must not run'); } }
  });
  controller.paintList = () => {};
  controller.refresh = () => new Promise(resolve => { finishRefresh = resolve; });

  const result = await controller.load();
  assert.equal(result.length, 1);
  assert.equal(stored[0].id, 'c1');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof finishRefresh, 'function');
  finishRefresh();
});


test('conversation list refresh keeps the last visible rows while network data loads', async () => {
  const existingRow = { dataset: { conversationId: 'old-chat' } };
  const list = {
    innerHTML: 'existing chat markup',
    firstChild: existingRow,
    querySelector(selector) { return selector === '[data-conversation-id]' ? existingRow : null; },
    querySelectorAll() { return []; },
    prepend(node) { this.firstChild = node; },
    addEventListener() {}
  };
  let rendered = 0;
  let stored = [];
  const controller = new ConversationListController({
    repository: { async listForUser() { return { ok: true, value: [{ id: 'new-chat', type: 'group', title: 'Новый чат' }] }; } },
    getConversations: () => stored,
    setConversations: rows => { stored = rows; },
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: {
      getElementById: id => id === 'chatList' ? list : null,
      createElement: () => ({ dataset: {}, addEventListener() {}, setAttribute() {} })
    },
    windowRef: { renderConversationList() { throw new Error('legacy renderer must not run'); } }
  });
  controller.paintList = () => { rendered += 1; };
  controller.refresh = async () => {};

  await controller.load();
  assert.equal(list.innerHTML, 'existing chat markup');
  assert.equal(rendered, 1);
  assert.equal(stored[0].id, 'new-chat');
});


test('load paints persisted activity order without waiting for preview hydration', async () => {
  let hydrationStarted = false;
  let finishHydration;
  let painted = false;
  const list = {
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild() {}
  };
  const controller = new ConversationListController({
    repository: {
      async listForUser() {
        return {
          ok: true,
          value: [{ id: 'recent-chat', type: 'direct', created_at: '2026-01-01', last_message_at: '2026-03-01', _rimLastMessageAt: '2026-03-01' }]
        };
      }
    },
    getConversations: () => [],
    setConversations: () => {},
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: {
      getElementById: id => id === 'chatList' ? list : null,
      createElement: () => new FakeNode()
    },
    windowRef: {}
  });
  controller.paintList = () => { painted = true; };
  controller.ensureFavoritesRow = () => {};
  controller.refresh = async () => {};
  controller.hydrateActivity = () => {
    hydrationStarted = true;
    return new Promise(resolve => { finishHydration = resolve; });
  };

  const result = await controller.load();
  assert.equal(result[0].id, 'recent-chat');
  assert.equal(painted, true, 'the persisted order must be painted before optional enrichment');
  assert.equal(hydrationStarted, true, 'preview enrichment should start after first paint');
  finishHydration();
});


test('conversation list paints immediately with cached peer identity and enriches it asynchronously', async () => {
  let releasePeers;
  let stored = [{ id: 'dm-1', type: 'direct', other_profile: { id: 'peer-1', display_name: 'Старое имя' } }];
  const paintedNames = [];
  const next = [{ id: 'dm-1', type: 'direct', title: 'Личная переписка' }];
  const controller = new ConversationListController({
    repository: {
      async listForUser() { return { ok: true, value: next }; },
      getDirectPeers() { return new Promise(resolve => { releasePeers = resolve; }); }
    },
    getConversations: () => stored,
    setConversations: rows => { stored = rows; },
    getUser: () => ({ id: 'account-a' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: () => null },
    windowRef: {}
  });
  controller.paintList = () => { paintedNames.push(stored[0]?.other_profile?.display_name || 'нет имени'); };
  controller.ensureFavoritesRow = () => {};
  controller.refresh = async () => {};
  const result = await controller.load();
  assert.equal(result.length, 1);
  assert.equal(stored[0].other_profile.display_name, 'Старое имя');
  assert.deepEqual(paintedNames, ['Старое имя'], 'the complete list paints without waiting for the peer query');
  releasePeers({ ok: true, value: { 'dm-1': { id: 'peer-1', display_name: 'Актуальное имя', username: 'current' } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stored[0].other_profile.display_name, 'Актуальное имя');
  assert.deepEqual(paintedNames, ['Старое имя', 'Актуальное имя']);
});


test('direct-chat preview shows last-message time and one or two read ticks', async () => {
  const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const row = new FakeNode();
  row.children = [name, preview];
  row.dataset.conversationId = 'dm-1';
  const chat = {
    id: 'dm-1', type: 'direct', title: 'Анна',
    _rimLastMessagePreview: 'Последнее сообщение',
    _rimLastMessageAt: '2026-12-20T09:00:00.000Z',
    _rimLastMessageCreatedAt: '2026-12-20T10:15:00.000Z',
    _rimLastMessageSenderId: 'me',
    _rimLastMessageRead: true
  };
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [chat], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: { getElementById: () => ({ querySelectorAll: () => [row] }) }
  });
  await controller.refresh();
  assert.equal(preview.textContent, 'Последнее сообщение');
  assert.equal(preview.dataset.rimTicks, '✓✓');
  assert.equal(preview.dataset.rimTicksState, 'read');
  assert.equal(name.dataset.rimTime, controller.formatLastMessageTime(chat),
    'preview time must use the message timestamp, not the sidebar activity watermark');
  chat._rimLastMessageRead = false;
  await controller.refresh();
  assert.equal(preview.dataset.rimTicks, '✓');
  assert.equal(preview.dataset.rimTicksState, 'sent');
  chat._rimLastMessageSenderId = 'peer';
  await controller.refresh();
  assert.equal(preview.dataset.rimTicks, '');
});


test('unresolved direct chats use a neutral placeholder until peer identity is available', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: { getElementById: () => null }, windowRef: {}
  });
  assert.equal(controller.conversationTitle({ id: 'dm-1', type: 'direct', title: 'Личные сообщения' }), 'Загрузка собеседника…');
  assert.equal(controller.conversationTitle({
    id: 'dm-1', type: 'direct', title: 'Личные сообщения',
    other_profile: { id: 'peer', display_name: 'Актуальное имя' }
  }), 'Актуальное имя');
  assert.equal(controller.conversationTitle({
    id: 'dm-2', type: 'direct', title: 'Явное название'
  }), 'Явное название');
});


test('sidebar read ticks honor the user privacy preference', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    getPreferences: () => ({ showRead: false }), avatarUrlFor: async () => null,
    logger: { warn() {} }, documentRef: { getElementById: () => null }, windowRef: {}
  });
  assert.equal(controller.lastMessageTicks({
    id: 'dm-1', type: 'direct', _rimLastMessageSenderId: 'me', _rimLastMessageRead: true
  }), '');
});


test('empty conversation does not display its creation date as a message send time', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: { getElementById: () => null }, windowRef: {}
  });
  assert.equal(controller.formatLastMessageTime({
    id: 'empty-dm', type: 'direct',
    created_at: '2026-12-20T08:00:00Z',
    _rimLastMessageAt: '2026-12-20T08:00:00Z',
    last_message_at: null
  }), '');
});


test('unresolved direct peer identity is resolved before the first sidebar paint', async () => {
  let releasePeers;
  let stored = [];
  const paintedNames = [];
  const rows = [{ id: 'dm-current', type: 'direct', title: 'Личная переписка' }];
  const controller = new ConversationListController({
    repository: {
      async listForUser() { return { ok: true, value: rows }; },
      getDirectPeers() {
        return new Promise(resolve => { releasePeers = resolve; });
      }
    },
    getConversations: () => stored,
    setConversations: value => { stored = value; },
    getUser: () => ({ id: 'account-current' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: () => null },
    windowRef: {}
  });
  controller.paintList = () => { paintedNames.push(controller.conversationTitle(stored[0])); };
  controller.ensureFavoritesRow = () => {};
  controller.refresh = async () => {};

  const loading = controller.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof releasePeers, 'function');
  assert.deepEqual(paintedNames, [], 'an unresolved generic label must not be painted as the peer name');

  releasePeers({
    ok: true,
    value: { 'dm-current': { id: 'peer-current', display_name: 'Актуальное имя', username: 'current' } }
  });
  const result = await loading;
  assert.equal(result[0].other_profile.display_name, 'Актуальное имя');
  assert.ok(paintedNames.length > 0);
  assert.ok(paintedNames.every(name => name === 'Актуальное имя'));
});
