import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src/composition/message-commands-surface.js'), 'utf8');

test('message action and forward chooser IDs never enter inline JavaScript', () => {
  const start = source.indexOf('win.rimOpenMessageActions =');
  const end = source.indexOf("logger?.info?.('composition.messageCommandsSurface.bound'", start);
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);
  assert.doesNotMatch(block, /onclick\s*=/i);
  assert.match(block, /data-rim-message-action="copy"/);
  assert.match(block, /data-rim-forward-target=/);
  assert.match(block, /data-message-id=/);
  assert.match(block, /data-rim-forward-hide/);
  assert.match(block, /messageActionRoot\?\.addEventListener\?\.\('click', messageActionHandler\)/);
  assert.match(block, /removeEventListener\?\.\('click', messageActionHandler\)/);
  assert.doesNotMatch(block, /rimFwdHide-/);
});


test('message command surface resolves state only through injected ports', async () => {
  const source = await readFile(new URL('../src/composition/message-commands-surface.js', import.meta.url), 'utf8');
  assert.match(source, /getConversations,/);
  assert.match(source, /const chatSource = getConversations\?\.\(\) \|\| \[\]/);
  assert.doesNotMatch(source, /__RIM_LEGACY_CONTEXT|win\.messagesCache|win\.conversations/);
});
