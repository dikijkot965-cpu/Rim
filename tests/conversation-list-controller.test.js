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
  assert.equal(preview1.textContent, 'Личная переписка');
  assert.equal(avatar1.textContent, 'А');
  assert.equal(name2.textContent, 'boris');
  assert.equal(preview2.textContent, 'Личная переписка');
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


test('conversation list waits for activity hydration before its stable first paint', async () => {
  let releaseHydration;
  let painted = false;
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
  controller.hydrateActivity = () => new Promise(resolve => { releaseHydration = resolve; });
  controller.paintList = () => { painted = true; };
  controller.ensureFavoritesRow = () => {};
  controller.refresh = async () => {};

  const pending = controller.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(painted, false, 'new rows must not paint with incomplete preview fields');
  releaseHydration();
  const result = await pending;
  assert.equal(result.length, 1);
  assert.equal(stored[0].id, 'c1');
  assert.equal(painted, true);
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


test('load hydrates the latest message before painting the persisted activity order', async () => {
  let paintedPreview = '';
  let stored = [];
  const list = { querySelector: () => null, querySelectorAll: () => [], appendChild() {} };
  const controller = new ConversationListController({
    repository: {
      async listForUser() {
        return { ok: true, value: [{ id: 'recent-chat', type: 'direct', title: 'Анна', created_at: '2026-01-01', last_message_at: '2026-03-01' }] };
      }
    },
    getConversations: () => stored,
    setConversations: rows => { stored = rows; },
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: id => id === 'chatList' ? list : null, createElement: () => new FakeNode() },
    windowRef: {}
  });
  controller.hydrateActivity = async () => { stored[0]._rimLastMessagePreview = 'Последнее сообщение'; };
  controller.paintList = () => { paintedPreview = stored[0]?._rimLastMessagePreview || ''; };
  controller.ensureFavoritesRow = () => {};
  controller.refresh = async () => {};

  await controller.load();
  assert.equal(paintedPreview, 'Последнее сообщение');
});


test('conversation list resolves authoritative peer identity before its first paint', async () => {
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
  const pending = controller.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(paintedNames, [], 'incomplete peer data must not be painted');
  releasePeers({ ok: true, value: { 'dm-1': { id: 'peer-1', display_name: 'Актуальное имя', username: 'current' } } });
  const result = await pending;
  assert.equal(result.length, 1);
  assert.equal(stored[0].other_profile.display_name, 'Актуальное имя');
  assert.deepEqual(paintedNames, ['Актуальное имя']);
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


test('secret chat preview never falls back to username or server plaintext and stays stable while local projection is pending', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: {}, windowRef: {}
  });
  const secret = {
    id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required',
    other_profile: { id: 'peer', username: 'secret_peer' },
    last_message_preview: 'server plaintext must not leak'
  };
  assert.equal(controller.previewText(secret), 'Секретный чат');
  assert.equal(controller.previewText(secret, 'Уже показанный локальный текст'), 'Уже показанный локальный текст');
  secret._rimLastMessagePreview = 'Расшифрованное локально сообщение';
  secret._rimLastMessagePreviewResolved = true;
  assert.equal(controller.previewText(secret), 'Расшифрованное локально сообщение');
});

test('direct chat preview does not use peer username as a last-message substitute', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} }, documentRef: {}, windowRef: {}
  });
  assert.equal(controller.previewText({
    id: 'dm-1', type: 'direct', other_profile: { username: 'anna' }
  }), 'Личная переписка');
});

test('blur preference marks preview text for visual blur without changing its content', async () => {
  const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const row = new FakeNode(); row.dataset.conversationId = 'c1'; row.children = [name, preview];
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [{
      id: 'c1', type: 'group', title: 'Группа', _rimLastMessagePreview: 'Содержимое сообщения'
    }],
    getUser: () => ({ id: 'me' }),
    getPreferences: () => ({ blurLastMessagePreviews: true }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: { getElementById: () => ({ querySelectorAll: () => [row] }) }, windowRef: {}
  });
  await controller.refresh();
  assert.equal(preview.textContent, 'Содержимое сообщения');
  assert.match(preview.className, /rim-preview-blurred/);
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


test('secret chat shows only a sent tick from local E2E delivery state, never a read tick', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: {}, windowRef: {}
  });
  const secret = {
    id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required',
    _rimLastMessageSenderId: 'me', _rimLastMessageRead: true
  };
  assert.equal(controller.lastMessageTicks(secret), '');
  secret._rimLastMessageDeliveryState = 'sent';
  assert.equal(controller.lastMessageTicks(secret), '✓');
  secret._rimLastMessageDeliveryState = 'pending';
  assert.equal(controller.lastMessageTicks(secret), '◷');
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


test('sidebar does not project legacy read ticks for device-local E2E chats', () => {
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null, logger: { warn() {} },
    documentRef: { getElementById: () => null }, windowRef: {}
  });
  assert.equal(controller.lastMessageTicks({
    id: 'secret-1', type: 'direct', is_secret: true, e2e_mode: 'required',
    _rimLastMessageSenderId: 'me', _rimLastMessageRead: true
  }), '');
});

test('avatar refresh keeps the current image until the replacement has loaded', async () => {
  const images = [];
  const doc = { createElement(tag) {
    assert.equal(tag, 'img');
    const image = { style: {}, complete: false };
    images.push(image);
    return image;
  }};
  const avatar = new FakeNode();
  avatar.dataset.rimPeerId = 'peer-1';
  avatar.dataset.rimAvatarSignature = 'peer-1:old.png:';
  avatar.dataset.rimAvatarReady = '1';
  avatar.children = [{ tagName: 'IMG', old: true }];
  avatar.querySelector = selector => selector === 'img' ? avatar.children.find(child => child.tagName === 'IMG') || null : null;
  avatar.replaceChildren = (...children) => { avatar.children = children; };
  const peer = { id: 'peer-1', avatar_path: 'new.png' };
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => 'https://cdn.example/new.png',
    logger: { warn() {} }, documentRef: doc, windowRef: {}
  });
  controller.renderToken = 1;
  await controller.paintAvatar(avatar, peer, 'Peer', 1);
  assert.equal(avatar.children[0].old, true);
  assert.equal(images.length, 1);
  images[0].onload();
  assert.equal(avatar.children[0], images[0]);
  assert.equal(avatar.dataset.rimAvatarReady, '1');
});

test('stale avatar requests release their pending lock for the next render token', async () => {
  let resolveUrl;
  let calls = 0;
  const avatar = new FakeNode();
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: () => {
      calls += 1;
      if (calls === 1) return new Promise(resolve => { resolveUrl = resolve; });
      return Promise.resolve(null);
    },
    logger: { warn() {} }, documentRef: { createElement: () => new FakeNode() }, windowRef: {}
  });
  controller.renderToken = 1;
  const stale = controller.paintAvatar(avatar, { id: 'peer', avatar_path: 'p.png' }, 'Peer', 1);
  controller.renderToken = 2;
  resolveUrl('https://cdn.example/p.png');
  await stale;
  assert.equal(avatar.dataset.rimAvatarPendingSignature, undefined);
  await controller.paintAvatar(avatar, { id: 'peer', avatar_path: 'p.png' }, 'Peer', 2);
  assert.equal(calls, 2);
  assert.equal(avatar.dataset.rimAvatarReady, '1');
});

test('older avatar request cannot clear a newer render token pending request', async () => {
  const pending = [];
  let image;
  const doc = { createElement: () => (image = { style: {}, complete: false }) };
  const avatar = new FakeNode();
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [], getUser: () => ({ id: 'me' }),
    avatarUrlFor: () => new Promise(resolve => pending.push(resolve)),
    logger: { warn() {} }, documentRef: doc, windowRef: {}
  });
  const peer = { id: 'peer', avatar_path: 'p.png' };
  controller.renderToken = 1;
  const first = controller.paintAvatar(avatar, peer, 'Peer', 1);
  controller.renderToken = 2;
  const second = controller.paintAvatar(avatar, peer, 'Peer', 2);
  pending[0]('https://cdn.example/old.png');
  await first;
  assert.equal(avatar.dataset.rimAvatarPendingToken, '2');
  pending[1]('https://cdn.example/new.png');
  await second;
  assert.equal(avatar.dataset.rimAvatarPendingToken, '2');
  image.onload();
  assert.equal(avatar.dataset.rimAvatarReady, '1');
  assert.equal(avatar.dataset.rimAvatarPendingToken, undefined);
});

test('stale avatar refresh cannot publish peer-resolved completion after a newer render', async () => {
  const pending = [];
  const avatar = Object.assign(new FakeNode(), { selector: '.avatar' });
  const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const row = new FakeNode();
  row.dataset.conversationId = 'dm';
  row.children = [avatar, name, preview];
  const chat = { id: 'dm', type: 'direct', other_profile: { id: 'peer', avatar_path: 'p.png' } };
  const controller = new ConversationListController({
    repository: {}, getConversations: () => [chat], getUser: () => ({ id: 'me' }),
    avatarUrlFor: () => new Promise(resolve => pending.push(resolve)),
    logger: { warn() {} },
    documentRef: { getElementById: () => ({ querySelectorAll: () => [row] }), createElement: () => new FakeNode() },
    windowRef: {}
  });
  let completed = 0;
  controller.onPeersResolved = () => { completed += 1; };
  const first = controller.refresh({ resolvePeers: false });
  const second = controller.refresh({ resolvePeers: false });
  pending[0](null);
  await first;
  assert.equal(completed, 0);
  pending[1](null);
  await second;
  assert.equal(completed, 1);
});

test('group and channel avatars are hydrated alongside direct-chat avatars', async () => {
  const requests = [];
  const makeRow = id => {
    const avatar = Object.assign(new FakeNode(), { selector: '.avatar' });
    const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
    const preview = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
    const row = new FakeNode();
    row.dataset.conversationId = id;
    row.children = [avatar, name, preview];
    return row;
  };
  const rows = [makeRow('dm'), makeRow('group'), makeRow('channel')];
  const chats = [
    { id: 'dm', type: 'direct', other_profile: { id: 'peer', avatar_path: 'peers/a.png' } },
    { id: 'group', type: 'group', title: 'Группа', avatar_path: 'groups/g.png' },
    { id: 'channel', type: 'channel', title: 'Канал', avatar_path: 'channels/c.png' }
  ];
  const controller = new ConversationListController({
    repository: {},
    getConversations: () => chats,
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async source => { requests.push(source?.avatar_path); return null; },
    logger: { warn() {} },
    documentRef: { getElementById: () => ({ querySelectorAll: () => rows }) }
  });
  await controller.refresh({ resolvePeers: false });
  assert.deepEqual(requests.sort(), ['channels/c.png', 'groups/g.png', 'peers/a.png']);
});

test('conversation list hydrates peer identity and message activity concurrently before painting', async () => {
  let releasePeers;
  let releaseActivity;
  let peerStarted = false;
  let activityStarted = false;
  let painted = false;
  let stored = [];
  const controller = new ConversationListController({
    repository: {
      async listForUser() {
        return { ok: true, value: [{ id: 'dm-parallel', type: 'direct', title: 'Диалог' }] };
      },
      getDirectPeers(_ids, _userId, options) {
        peerStarted = true;
        assert.deepEqual(options, { includePresence: false },
          'presence lookup must not add a sequential network round trip to first paint');
        return new Promise(resolve => { releasePeers = resolve; });
      }
    },
    getConversations: () => stored,
    setConversations: rows => { stored = rows; },
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: () => null },
    windowRef: {}
  });
  controller.hydrateActivity = (_ids, options) => {
    activityStarted = true;
    assert.deepEqual(options, { render: false });
    return new Promise(resolve => { releaseActivity = resolve; });
  };
  controller.paintList = () => { painted = true; };
  controller.ensureFavoritesRow = () => {};

  const pending = controller.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(peerStarted, true);
  assert.equal(activityStarted, true, 'activity lookup must start without waiting for peer lookup');
  assert.equal(painted, false, 'the list must still wait for both hydration paths before painting');
  const firstPaintToken = controller.pendingFirstPaintToken;
  await controller.refresh();
  assert.equal(controller.pendingFirstPaintToken, firstPaintToken,
    'a background refresh must not invalidate the in-flight first paint');
  releasePeers({ ok: true, value: { 'dm-parallel': { id: 'peer', display_name: 'Собеседник' } } });
  releaseActivity();
  await pending;
  assert.equal(painted, true);
  assert.equal(stored[0].other_profile.display_name, 'Собеседник');
});


test('realtime render requests are held until first chat-list hydration completes', () => {
  let created = 0;
  let appended = 0;
  const list = {
    children: { length: 0, [Symbol.iterator]: function* () {} },
    appendChild() { appended += 1; },
    insertBefore() {},
    removeChild() {},
    querySelector() { return null; }
  };
  const controller = new ConversationListController({
    repository: {},
    getConversations: () => [],
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: {
      getElementById: id => id === 'chatList' ? list : null,
      createElement: () => { created += 1; return new FakeNode(); }
    },
    windowRef: {}
  });
  controller.ensureFavoritesRow = () => {};
  controller.bindListEvents = () => {};
  controller.pendingFirstPaintToken = 7;
  controller.paintList();
  assert.equal(created, 0, 'intermediate realtime paint must be suppressed');
  controller.pendingFirstPaintToken = null;
  controller.paintList();
  assert.equal(created, 1, 'normal painting resumes after hydration');
  assert.equal(appended, 1);
});


test('conversation list discards a pending account snapshot after the active account changes', async () => {
  let currentUser = { id: 'account-a' };
  let releaseList;
  let stored = [{ id: 'existing', type: 'group', title: 'Existing' }];
  let paints = 0;
  const controller = new ConversationListController({
    repository: {
      listForUser(userId) {
        assert.equal(userId, 'account-a');
        return new Promise(resolve => { releaseList = resolve; });
      }
    },
    getConversations: () => stored,
    setConversations: rows => { stored = rows; },
    getUser: () => currentUser,
    avatarUrlFor: async () => null,
    logger: { warn() {} },
    documentRef: { getElementById: () => null },
    windowRef: {}
  });
  controller.paintList = () => { paints += 1; };

  const pending = controller.load();
  currentUser = { id: 'account-b' };
  releaseList({ ok: true, value: [{ id: 'private-a', type: 'direct', title: 'Account A conversation' }] });
  await pending;

  assert.deepEqual(stored, [{ id: 'existing', type: 'group', title: 'Existing' }],
    'a late response from account A must not replace account B state');
  assert.equal(paints, 0, 'a stale account snapshot must never paint');
});


test('conversation list still refreshes cached rows when optional peer hydration fails', async () => {
  const name = Object.assign(new FakeNode(), { selector: '.chat-item-name' });
  const preview = Object.assign(new FakeNode(), { selector: '.chat-item-preview' });
  const avatar = Object.assign(new FakeNode(), { selector: '.avatar' });
  const row = new FakeNode();
  row.dataset.conversationId = 'c1';
  row.children = [name, preview, avatar];
  const list = { querySelectorAll: () => [row] };
  let warnings = 0;
  const controller = new ConversationListController({
    repository: {
      async getDirectPeers() { throw new Error('temporary peer lookup failure'); }
    },
    getConversations: () => [{
      id: 'c1',
      type: 'direct',
      other_profile: { id: 'peer-1', display_name: 'Сохранённый собеседник' },
      _rimLastMessagePreview: 'Последнее сообщение'
    }],
    getUser: () => ({ id: 'me' }),
    avatarUrlFor: async () => null,
    logger: { warn() { warnings += 1; } },
    documentRef: { getElementById: () => list, createElement: tag => Object.assign(new FakeNode(), { tagName: tag }) }
  });

  await assert.doesNotReject(() => controller.refresh());
  assert.equal(name.textContent, 'Сохранённый собеседник');
  assert.equal(preview.textContent, 'Последнее сообщение');
  assert.equal(avatar.textContent, 'С');
  assert.equal(warnings, 1);
});
