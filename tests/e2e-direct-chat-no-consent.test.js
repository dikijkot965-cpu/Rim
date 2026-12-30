import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('secret direct chat creation is not gated by recipient acceptance', async () => {
  const repository = await read('src/infrastructure/supabase/e2e-scope-repository.js');
  const app = await read('src/app.js');
  assert.doesNotMatch(repository, /rim_e2e_get_direct_invitation_status|pendingSecretRequest|invitationStatus/);
  assert.doesNotMatch(app, /pendingSecretRequest/);
  assert.match(repository, /rim_e2e_get_scope_device_readiness/);
  assert.match(repository, /membershipTable/);
});

test('secret chat search uses the device-local store and ordinary search stays conversation-scoped', async () => {
  const controller = await read('src/application/message-search-controller.js');
  const composition = await read('src/composition/message-timeline-surface.js');
  const store = await read('src/security/e2e/local-message-store.js');
  assert.match(composition, /new MessageSearchController\(\{/);
  assert.match(controller, /e2eMessageStore\.searchConversation/);
  assert.match(controller, /repository\.searchInConversation\(conversation\.id/);
  assert.match(store, /No plaintext query or result is sent to Supabase/);
  assert.match(store, /rows\.length > 5000/);
});

test('superseded consent guard remains archived and explicitly forbidden from deployment', async () => {
  const doc = await read('docs/security/E2E_DIRECT_CHAT_NO_CONSENT_2026-12-09.md');
  assert.match(doc, /Do not apply this migration/);
  assert.match(doc, /does not mean.*send plaintext/i);
});

test('first secret direct message does not require peer challenge acknowledgement', async () => {
  const commands = await read('src/application/message-command-service.js');
  const runtime = await read('src/security/e2e/signal-protocol-runtime.js');
  const sendStart = commands.indexOf('async sendText(');
  const sendEnd = commands.indexOf('\n  async ', sendStart + 20);
  const sendBody = commands.slice(sendStart, sendEnd > sendStart ? sendEnd : undefined);
  assert.match(sendBody, /transportReady/);
  assert.match(sendBody, /sendDirect\(protectedScope\.peerUserId/);
  assert.doesNotMatch(sendBody, /verifyScopeExchange|verifyPeerExchange/);
  const directStart = runtime.indexOf('async sendDirect(');
  const directEnd = runtime.indexOf('\n  async sendGroup(', directStart);
  const directBody = runtime.slice(directStart, directEnd > directStart ? directEnd : undefined);
  assert.match(directBody, /client\.send\(recipient, payload/);
  assert.doesNotMatch(directBody, /verifyPeerExchange|challenge|ACK/);
});
