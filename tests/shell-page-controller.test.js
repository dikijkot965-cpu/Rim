import { ShellPageController } from '../src/application/shell-page-controller.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
test('shell page controller provides fullPage for More/Tools', () => {
  const page = readFileSync(join(root, 'src/application/shell-page-controller.js'), 'utf8');
  const shell = readFileSync(join(root, 'src/composition/shell-surface.js'), 'utf8');
  assert.match(page, /fullPage\(/);
  assert.match(page, /rimClosePage|closePage/);
  assert.match(shell, /ShellPageController/);
  assert.match(shell, /shellPage\.bindGlobals/);
});
test('favorites row uses chat-item structure', () => {
  const list = readFileSync(join(root, 'src/application/conversation-list-controller.ts'), 'utf8');
  assert.match(list, /chat-item-name">Избранное/);
  assert.match(list, /chat-item-preview">Личные заметки/);
});


test('shell page controller restores only the globals it still owns on dispose', () => {
  const previous = {
    fullPage: () => 'previous-page',
    rimClosePage: () => 'previous-rim-close',
    closePage: () => 'previous-close',
    setNavActive: () => 'previous-nav',
    __RIM_SHELL_PAGE_OWNED: false
  };
  const win = { ...previous };
  const controller = new ShellPageController({ documentRef: {}, windowRef: win });
  controller.bindGlobals();
  const ownedFullPage = win.fullPage;
  assert.notEqual(ownedFullPage, previous.fullPage);
  assert.equal(win.__RIM_SHELL_PAGE_OWNED, true);
  controller.dispose();
  assert.equal(win.fullPage, previous.fullPage);
  assert.equal(win.rimClosePage, previous.rimClosePage);
  assert.equal(win.closePage, previous.closePage);
  assert.equal(win.setNavActive, previous.setNavActive);
  assert.equal(win.__RIM_SHELL_PAGE_OWNED, false);
});

test('shell page controller does not overwrite globals installed by a later owner', () => {
  const win = {};
  const controller = new ShellPageController({ documentRef: {}, windowRef: win });
  controller.bindGlobals();
  const laterFullPage = () => 'later-owner';
  win.fullPage = laterFullPage;
  controller.dispose();
  assert.equal(win.fullPage, laterFullPage);
  assert.equal(win.__RIM_SHELL_PAGE_OWNED, true, 'do not clear the ownership marker while another owner has replaced a global');
});
