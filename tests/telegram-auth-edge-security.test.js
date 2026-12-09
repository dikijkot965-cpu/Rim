import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'supabase/functions/telegram-auth/index.ts'), 'utf8');

test('Telegram OAuth endpoint bounds request memory before parsing JSON', () => {
  assert.match(source, /const MAX_REQUEST_BODY_BYTES = 16 \* 1024/);
  assert.match(source, /request\.headers\.get\("content-length"\)/);
  assert.match(source, /Number\.isSafeInteger\(declaredLength\)/);
  assert.match(source, /const rawBody = await request\.text\(\)/);
  assert.match(source, /encoder\.encode\(rawBody\)\.byteLength > MAX_REQUEST_BODY_BYTES/);
  assert.match(source, /JSON\.parse\(rawBody\)/);
  assert.match(source, /Array\.isArray\(parsedBody\)/);
  assert.doesNotMatch(source, /await request\.json\(\)/);
});

test('Telegram OAuth request hardening preserves provider and PKCE verification', () => {
  assert.match(source, /verifyTelegramIdToken/);
  assert.match(source, /code_verifier: verifier/);
  assert.match(source, /code_verifier/);
  assert.match(source, /claims\.nonce !== expectedNonce/);
  assert.match(source, /claims\.iss !== ISSUER/);
  assert.match(source, /audiences\.includes\(TELEGRAM_CLIENT_ID\)/);
  assert.match(source, /redirectUri !== TELEGRAM_REDIRECT_URI/);
});
