import test from 'node:test';
import assert from 'node:assert/strict';
import { FavoritesWorkspace } from '../src/features/favorites-workspace.js';

function classList(initial = []) {
  const values = new Set(initial);
  return {
    add(...names) { names.forEach(name => values.add(name)); },
    remove(...names) { names.forEach(name => values.delete(name)); },
    contains(name) { return values.has(name); }
  };
}

test('closing Favorites restores the mobile conversation list', () => {
  let removed = 0;
  const chatWindow = { classList: classList(['open', 'mobile-active']) };
  const sidebar = { classList: classList(['mobile-hidden']) };
  const documentRef = {
    getElementById(id) { return id === 'chatWindow' ? chatWindow : id === 'sidebar' ? sidebar : null; }
  };
  const workspace = new FavoritesWorkspace({
    db: {}, getUser: () => ({ id: 'u1' }), writer: {}, logger: {},
    documentRef, windowRef: {}
  });
  workspace.root = { remove() { removed += 1; } };

  workspace.close();

  assert.equal(removed, 1);
  assert.equal(workspace.root, null);
  assert.equal(chatWindow.classList.contains('open'), false);
  assert.equal(chatWindow.classList.contains('mobile-active'), false);
  assert.equal(sidebar.classList.contains('mobile-hidden'), false);
});

test('closing Favorites for Lite Writer does not collapse the writer host', () => {
  const chatWindow = { classList: classList(['open', 'mobile-active']) };
  const sidebar = { classList: classList(['mobile-hidden']) };
  const documentRef = {
    getElementById(id) { return id === 'chatWindow' ? chatWindow : id === 'sidebar' ? sidebar : null; }
  };
  const workspace = new FavoritesWorkspace({
    db: {}, getUser: () => ({ id: 'u1' }), writer: {}, logger: {},
    documentRef, windowRef: {}
  });
  workspace.root = { remove() {} };

  workspace.close({ restoreChatList: false });

  assert.equal(chatWindow.classList.contains('mobile-active'), true);
  assert.equal(sidebar.classList.contains('mobile-hidden'), true);
});


test('late Favorites query cannot overwrite the tab selected later', async () => {
  let resolveNotes;
  const out = { innerHTML: '', textContent: '', querySelectorAll: () => [] };
  const root = {
    querySelectorAll: () => [],
    querySelector: selector => selector === '#rimFavoritesContent' ? out : null
  };
  const workspace = new FavoritesWorkspace({
    db: { from: () => ({ select() { return this; }, eq() { return this; }, in(_key, values) { this.kind = values[0]; return this; }, order() { return this; }, limit() { return this; }, then(resolve) { if (this.kind === 'text') resolveNotes = resolve; else resolve({ data: [{ id: 'm1', title: 'message-tab' }], error: null }); } }) },
    getUser: () => ({ id: 'u1' }), writer: {}, logger: { error() {} },
    documentRef: {}, windowRef: {}
  });
  workspace.root = root;
  const notes = workspace.openTab('notes');
  await workspace.openTab('messages');
  resolveNotes({ data: [{ id: 'n1', title: 'stale-note-tab' }], error: null });
  await notes;
  assert.match(out.innerHTML, /message-tab/);
  assert.doesNotMatch(out.innerHTML, /stale-note-tab/);
});


test('Favorites shows an error instead of leaving a permanent loader when a query rejects', async () => {
  const out = { innerHTML: '', textContent: '', querySelectorAll: () => [] };
  const root = { querySelectorAll: () => [], querySelector: selector => selector === '#rimFavoritesContent' ? out : null };
  const workspace = new FavoritesWorkspace({
    db: { from: () => ({ select() { return this; }, eq() { return this; }, in() { return this; }, order() { return this; }, limit() { return this; }, then(_resolve, reject) { reject(new Error('offline')); } }) },
    getUser: () => ({ id: 'u1' }), writer: {}, logger: { error() {} },
    documentRef: {}, windowRef: {}
  });
  workspace.root = root;
  await workspace.openTab('notes');
  assert.match(out.textContent, /Не удалось загрузить материалы/);
});
