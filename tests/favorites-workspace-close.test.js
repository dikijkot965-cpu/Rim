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
