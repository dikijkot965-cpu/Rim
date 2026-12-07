import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('chat info separates pending invitation consent from E2E identity verification', () => {
  const source = readFileSync(join(root, 'src/application/chat-info-controller.js'), 'utf8');
  assert.match(source, /isSecretInvitationPending/);
  assert.match(source, /secretInvitation\?\.accepted !== true/);
  assert.match(source, /data-rim-info-action="accept-secret-invitation"/);
  assert.match(source, /data-rim-info-action="decline-secret-invitation"/);
  assert.match(source, /data-rim-info-action="cancel-secret-invitation"/);
  assert.match(source, /data-rim-info-action="verify-e2e"/);
  assert.match(source, /rimVerifyE2E\?\.\(\)/);
  assert.match(source, /const e2eAction = secretInvitationError\s*\? ''/);
});
