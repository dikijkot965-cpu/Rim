import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('app claims chat-info and pinned-messages ownership through chat-audience composition', () => {
  const app = readFileSync(join(root, 'src/app.js'), 'utf8');
  assert.match(app, /bindChatAudience/);
  // class lives in composition modules: // moved to composition: assert.match(app, /ChatInfoController/);
  // class lives in composition modules: // moved to composition: assert.match(app, /PinnedMessagesController/);

  const composition = readFileSync(join(root, 'src/composition/chat-audience.js'), 'utf8');
  assert.match(composition, /bindGlobal\((['"])openChatInfo\1/);
  assert.match(composition, /openChatInfo/);
  assert.match(composition, /openPinnedMessages/);
  assert.match(composition, /bindGlobal\((['"])openPinnedMessages\1/);
  assert.match(composition, /bindGlobal\((['"])pinMessage\1/);
  assert.match(composition, /bindGlobal\((['"])unpinMessage\1/);
  assert.match(composition, /bindOwnedGlobal/);
  assert.doesNotMatch(composition, /win\.openChatInfo\s*=/);
});
