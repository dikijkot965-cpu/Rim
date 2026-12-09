import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('secret direct chat creation is not gated by recipient acceptance', async () => {
  const repository = await read('src/infrastructure/supabase/e2e-scope-repository.js');
  const app = await read('src/app.js');
  assert.doesNotMatch(repository, /rim_e2e_get_direct_invitation_status|pendingSecretRequest|invitationStatus/);
  assert.doesNotMatch(app, /pendingSecretRequest/);
  assert.match(repository, /Secret direct chats are created immediately for both members/);
});

test('secret chat search uses the device-local store and ordinary search stays conversation-scoped', async () => {
  const controller = await read('src/application/message-search-controller.js');
  const app = await read('src/app.js');
  const timelineSurface = await read('src/composition/message-timeline-surface.js');
  const store = await read('src/security/e2e/local-message-store.js');
  assert.match(timelineSurface, /new MessageSearchController\(\{[\s\S]*?repository: messageRepository,[\s\S]*?e2eMessageStore/);
  assert.match(timelineSurface, /win\.rimSearchInConversation = \(\) => messageSearch\.open\(\)/);
  assert.match(app, /data-rim-chat-menu-action="search"/);
  assert.match(app, /window\.rimSearchInConversation\?\.\(\)/);
  assert.match(controller, /e2eMessageStore\?\.searchConversation/);
  assert.match(controller, /repository\.searchInConversation\(conversation\.id/);
  assert.match(store, /No plaintext query or result is sent to Supabase/);
  assert.match(store, /rows\.length > 5000/);
});

test('superseded consent guard remains archived and explicitly forbidden from deployment', async () => {
  const doc = await read('docs/security/E2E_DIRECT_CHAT_NO_CONSENT_2026-12-09.md');
  assert.match(doc, /Do not apply this migration/);
  assert.match(doc, /does not mean.*send plaintext/i);
});
