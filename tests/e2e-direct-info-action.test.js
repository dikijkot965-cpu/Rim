import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('secret direct chats do not expose invitation acceptance or rejection actions', () => {
  const source = readFileSync(join(root, 'src/application/chat-info-controller.js'), 'utf8');
  assert.match(source, /const secretInvitation = \{ accepted: true \}/);
  assert.match(source, /Проверить личность собеседника/);
  assert.doesNotMatch(source, /data-rim-info-action="accept-secret-invitation"/);
  assert.doesNotMatch(source, /data-rim-info-action="decline-secret-invitation"/);
  assert.doesNotMatch(source, /data-rim-info-action="cancel-secret-invitation"/);
});

test('secret direct scope readiness is based on member devices, not peer consent', () => {
  const source = readFileSync(join(root, 'src/infrastructure/supabase/e2e-scope-repository.js'), 'utf8');
  assert.match(source, /Secret direct chats are created immediately for both members/);
  assert.match(source, /rim_e2e_get_scope_device_readiness/);
  assert.doesNotMatch(source, /pendingSecretRequest/);
  assert.doesNotMatch(source, /Передача сообщений заблокирована/);
});
