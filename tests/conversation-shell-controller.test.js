import test from 'node:test';
import assert from 'node:assert/strict';
import { ConversationShellController } from '../src/application/conversation-shell-controller.js';

function createDocument() {
  const nodes = {
    chatHeadName: { textContent: '' },
    chatHeadStatus: { textContent: '' },
    chatHeadAvatar: { textContent: '', querySelector() { return null; }, innerHTML: '' },
    app: { classList: { add(...args) { this._added = args; }, remove(...args) { this._removed = args; }, _added: [], _removed: [] } },
    chatWindow: { classList: { add(...args) { this._added = args; }, remove(...args) { this._removed = args; }, _added: [], _removed: [] } },
    sidebar: { classList: { add(...args) { this._added = args; }, remove(...args) { this._removed = args; }, _added: [], _removed: [] } },
    rimGroupSettingsButton: null,
    rimChatHeadActionsLeft: { append(node) { this._buttons.push(node); }, _buttons: [] }
  };
  const head = {
    append(node) { this._buttons.push(node); this._btn = node; },
    _btn: null,
    _buttons: []
  };
  return {
    getElementById(id) {
      if (id === 'rimGroupSettingsButton') return nodes.rimGroupSettingsButton;
      return nodes[id] || null;
    },
    querySelector(sel) {
      if (sel === '#chatWindow .chat-head') return head;
      if (sel === '#chatWindow .chat-head .chat-head-actions-left') return nodes.rimChatHeadActionsLeft;
      return null;
    },
    createElement(tag) {
      return { id: '', type: '', className: '', title: '', textContent: '', addEventListener() {}, tag };
    },
    _nodes: nodes,
    _head: head
  };
}

test('shell paints provisional group header and settings button', () => {
  const documentRef = createDocument();
  const opens = [];
  const controller = new ConversationShellController({
    client: {},
    documentRef,
    windowRef: { rimOpenGroupSettings: id => opens.push(id), renderConversationList() {} }
  });
  controller.applyAfterSelection({ id: 'g1', type: 'group', title: 'Имперский штаб' });
  assert.equal(documentRef._nodes.chatHeadName.textContent, 'Имперский штаб');
  assert.equal(documentRef._nodes.chatHeadStatus.textContent, 'Групповая беседа');
  assert.equal(documentRef._nodes.chatHeadAvatar.textContent, '♧');
  const ids = documentRef._nodes.rimChatHeadActionsLeft._buttons.map(b => b.id);
  assert.ok(ids.includes('rimGroupSettingsButton'));
  assert.ok(!ids.includes('pinnedShortcut'));
  assert.deepEqual(documentRef._nodes.chatWindow.classList._added, ['open', 'mobile-active']);
  assert.deepEqual(documentRef._nodes.app.classList._added, ['rim-chat-focus']);
  controller.dispose();
});

test('shell uses direct defaults without group button', () => {
  const documentRef = createDocument();
  const controller = new ConversationShellController({
    client: {},
    documentRef,
    windowRef: { renderConversationList() {} }
  });
  controller.applyAfterSelection({ id: 'd1', type: 'direct' });
  assert.equal(documentRef._nodes.chatHeadName.textContent, '\u00a0');
  assert.equal(documentRef._nodes.chatHeadStatus.textContent, '');
  assert.equal(documentRef._nodes.chatHeadStatus.hidden, true);
  assert.equal(documentRef._nodes.chatHeadAvatar.textContent, '♙');
  const ids = documentRef._head._buttons.map(b => b.id);
  assert.ok(!ids.includes('pinnedShortcut'));
  assert.ok(!ids.includes('rimGroupSettingsButton'));
  controller.dispose();
});

test('direct provisional header never paints the legacy generic conversation label', () => {
  const documentRef = createDocument();
  const controller = new ConversationShellController({ client: {}, documentRef, windowRef: {} });
  controller.paintProvisionalHeader({ id: 'd2', type: 'direct', title: 'Личная переписка' });
  assert.equal(documentRef._nodes.chatHeadName.textContent, '\u00a0');
  assert.equal(documentRef._nodes.chatHeadStatus.textContent, '');
  assert.equal(documentRef._nodes.chatHeadStatus.hidden, true);
  controller.dispose();
});


test('closing the mobile shell clears every full-screen chat class', () => {
  const documentRef = createDocument();
  const controller = new ConversationShellController({ client: {}, documentRef, windowRef: {} });
  controller.openMobileShell();
  controller.closeMobileShell();
  assert.deepEqual(documentRef._nodes.app.classList._removed, ['rim-chat-focus']);
  assert.deepEqual(documentRef._nodes.chatWindow.classList._removed, ['open', 'mobile-active']);
  assert.deepEqual(documentRef._nodes.sidebar.classList._removed, ['mobile-hidden']);
  controller.dispose();
});


test('shell can skip its compatibility list renderer when the open service owns the list pass', () => {
  const documentRef = createDocument();
  let renderCalls = 0;
  const controller = new ConversationShellController({
    client: {},
    documentRef,
    windowRef: { renderConversationList() { renderCalls += 1; } }
  });
  controller.applyAfterSelection({ id: 'd-render', type: 'direct' }, { renderList: false });
  assert.equal(renderCalls, 0);
  assert.deepEqual(documentRef._nodes.app.classList._added, ['rim-chat-focus']);
  assert.deepEqual(documentRef._nodes.chatWindow.classList._added, ['open', 'mobile-active']);
  controller.applyAfterSelection({ id: 'd-render', type: 'direct' });
  assert.equal(renderCalls, 1);
  controller.dispose();
});


test('changing the active conversation cancels a pending header long-press action', async () => {
  const documentRef = createDocument();
  let searches = 0;
  const controller = new ConversationShellController({
    client: {},
    documentRef,
    windowRef: { rimSearchInConversation() { searches += 1; } }
  });
  controller.paintProvisionalHeader({ id: 'old-dm', type: 'direct' });
  controller.headerPointerDownHandler({
    isPrimary: true, button: 0, clientX: 10, clientY: 10,
    target: { closest() { return null; } }
  });
  assert.ok(controller.longPressTimer);
  controller.paintProvisionalHeader({ id: 'new-dm', type: 'direct' });
  await new Promise(resolve => setTimeout(resolve, 560));
  assert.equal(searches, 0);
  assert.equal(controller.longPressTimer, null);
  controller.dispose();
});

test('group avatar is rendered as an image node and rejects unsafe URL schemes', async () => {
  const documentRef = createDocument();
  const inserted = [];
  documentRef._nodes.chatHeadAvatar.replaceChildren = (...nodes) => inserted.push(...nodes);
  documentRef.createElement = tag => {
    if (tag === 'img') return { src: '', alt: '', style: {} };
    return { id: '', type: '', className: '', title: '', textContent: '', addEventListener() {}, tag };
  };
  const warnings = [];
  const controller = new ConversationShellController({
    client: { storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'javascript:alert(1)' }, error: null }) }) } },
    documentRef, windowRef: {},
    logger: { warn(event) { warnings.push(event); } }
  });
  const result = await controller.applyGroupAvatar({ id: 'g1', type: 'group', avatar_path: 'g1/avatar.webp' });
  assert.equal(result, null);
  assert.equal(inserted.length, 0);
  assert.ok(warnings.includes('chat.shell.group_avatar.invalid_url'));
  await controller.dispose();
});

test('group avatar uses a DOM image node rather than interpolated HTML', async () => {
  const documentRef = createDocument();
  let inserted = null;
  documentRef._nodes.chatHeadAvatar.replaceChildren = node => { inserted = node; };
  documentRef.createElement = tag => tag === 'img'
    ? { src: '', alt: '', style: {} }
    : { id: '', type: '', className: '', title: '', textContent: '', addEventListener() {}, tag };
  const controller = new ConversationShellController({
    client: { storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'https://cdn.example.test/avatar.webp?sig=ok' }, error: null }) }) } },
    documentRef, windowRef: {}
  });
  const result = await controller.applyGroupAvatar({ id: 'g1', type: 'group', avatar_path: 'g1/avatar.webp' });
  assert.equal(result, 'https://cdn.example.test/avatar.webp?sig=ok');
  assert.equal(inserted.alt, 'Аватар группы');
  assert.equal(inserted.src, result);
  assert.equal(typeof inserted.style.objectFit, 'string');
  assert.equal(documentRef._nodes.chatHeadAvatar.innerHTML, '');
  await controller.dispose();
});

test('dispose is idempotent and invalidates the active conversation', () => {
  const controller = new ConversationShellController({ client: {}, documentRef: createDocument(), windowRef: {} });
  controller.paintProvisionalHeader({ id: 'g1', type: 'group' });
  controller.dispose();
  assert.doesNotThrow(() => controller.dispose());
  assert.equal(controller.activeConversation, null);
});


test('closing the shell cancels a pending long-press and releases the active conversation', async () => {
  const documentRef = createDocument();
  let searches = 0;
  const controller = new ConversationShellController({
    client: {}, documentRef,
    windowRef: { rimSearchInConversation() { searches += 1; } }
  });
  controller.paintProvisionalHeader({ id: 'dm-before-back', type: 'direct' });
  controller.headerPointerDownHandler({
    isPrimary: true, button: 0, clientX: 4, clientY: 4,
    target: { closest() { return null; } }
  });
  controller.closeMobileShell();
  assert.equal(controller.activeConversation, null);
  await new Promise(resolve => setTimeout(resolve, 560));
  assert.equal(searches, 0);
  controller.dispose();
});


test('closing the shell invalidates a pending group-avatar request', async () => {
  const documentRef = createDocument();
  let resolveSignedUrl;
  const inserted = [];
  documentRef._nodes.chatHeadAvatar.replaceChildren = (...nodes) => inserted.push(...nodes);
  documentRef.createElement = tag => tag === 'img'
    ? { src: '', alt: '', style: {} }
    : { id: '', type: '', className: '', title: '', textContent: '', addEventListener() {}, tag };
  const controller = new ConversationShellController({
    client: { storage: { from: () => ({ createSignedUrl: () => new Promise(resolve => { resolveSignedUrl = resolve; }) }) } },
    documentRef, windowRef: {}
  });
  const pending = controller.applyGroupAvatar({ id: 'g-pending', type: 'group', avatar_path: 'g-pending/avatar.webp' });
  controller.closeMobileShell();
  resolveSignedUrl({ data: { signedUrl: 'https://cdn.example.test/avatar.webp' }, error: null });
  assert.equal(await pending, null);
  assert.equal(inserted.length, 0, 'a stale request must not paint into a closed chat header');
  controller.dispose();
});
