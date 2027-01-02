import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('chat info is composed once and receives explicit state and presentation ports', async () => {
  const app = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');
  const surface = await readFile(new URL('../src/composition/chat-audience.js', import.meta.url), 'utf8');
  const bootstrap = await readFile(new URL('../assets/js/rim-runtime-bootstrap.js', import.meta.url), 'utf8');
  assert.match(app, /bindChatAudience\(/);
  assert.match(app, /getActiveConversation: legacy\.getActiveConversation/);
  assert.match(app, /getConversationList: legacy\.getConversations/);
  assert.match(app, /conversationTitle: displayConversationTitle/);
  assert.equal((app.match(/new ChatInfoController\(/g) || []).length, 0, 'app must not create a duplicate controller');
  assert.match(surface, /new ChatInfoController\(/);
  assert.match(surface, /getActiveConversation: readActiveConversation/);
  assert.match(surface, /getConversationList,/);
  assert.match(surface, /conversationTitle,/);
  assert.match(surface, /bindGlobal\((['"])openChatInfo\1/);
  assert.match(surface, /chatInfo\)?\.dispose/);
  assert.doesNotMatch(bootstrap, /function conversationTitle/);
});
