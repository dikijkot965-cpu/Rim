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
  assert.match(app, /4\.1\.8-iteration\.163/);

  const composition = readFileSync(join(root, 'src/composition/chat-audience.js'), 'utf8');
  assert.match(composition, /win\.openChatInfo = async/);
  assert.match(composition, /__RIM_PINNED_MESSAGES_OWNED/);
  assert.match(composition, /openChatInfo/);
  assert.match(composition, /openPinnedMessages/);
  assert.match(composition, /win\.openPinnedMessages = async/);
  assert.match(composition, /win\.pinMessage = async/);
});
