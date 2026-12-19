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
