import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'src/composition/message-commands-surface.js'), 'utf8');
const forward = fs.readFileSync(path.join(root, 'src/application/forward-message-service.js'), 'utf8');
const service = fs.readFileSync(path.join(root, 'src/application/message-command-service.js'), 'utf8');

test('message action and forward chooser IDs never enter inline JavaScript', () => {
  const start = source.search(/bindGlobal\((['"])rimOpenMessageActions\1/);
  const end = source.slice(start).search(/logger\?\.info\?\.\((['"])composition\.messageCommandsSurface\.bound\1/) + start;
  assert.ok(start >= 0 && end > start);
  const block = source.slice(start, end);
  assert.doesNotMatch(block, /onclick\s*=/i);
  assert.match(block, /data-rim-message-action="copy"/);
  assert.match(block, /data-message-id=/);
  assert.match(block, /messageActionRoot\?\.addEventListener\?\.\((['"])click\1, messageActionHandler\)/);
  assert.match(block, /removeEventListener\?\.\((['"])click\1, messageActionHandler\)/);
  assert.doesNotMatch(block, /rimFwdHide-/);

  assert.doesNotMatch(forward, /onclick\s*=/i);
  assert.match(forward, /data-rim-forward-action="choose"/);
  assert.match(forward, /data-message-id="\$\{id\}"/);
  assert.match(forward, /data-conversation-id="\$\{esc\(c\.id\)\}"/);
  assert.ok(forward.includes('modalRoot'));
});

test('message command and forwarding services resolve state only through injected ports', () => {
  assert.match(source, /getConversations,/);
  assert.match(source, /getConversations: listForwardConversations/);
  assert.match(source, /getActiveConversation: getConversation/);
  assert.match(forward, /this\.getConversations\?\.\(\) \|\| \[\]/);
  assert.match(service, /this\.getConversation\(\)/);
  assert.match(service, /this\.getUser\(\)/);
  assert.doesNotMatch(source + forward + service, /__RIM_LEGACY_CONTEXT|win\.messagesCache|win\.conversations/);
});
