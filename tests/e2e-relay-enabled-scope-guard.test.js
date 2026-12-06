import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/archive/unapplied/20261206072500_rim_e2e_relay_enabled_scope_guard.sql', import.meta.url), 'utf8');


const relay = await readFile(new URL('../supabase/functions/rim-e2e-relay/index.ts', import.meta.url), 'utf8');

test('public relay actions remain behind the database shared-scope triggers', () => {
  assert.match(relay, /action === ["']fetch_prekey_bundle["']/);
  assert.match(relay, /db\.rpc\(["']rim_e2e_relay_fetch_prekey_bundle["']/);
  assert.match(relay, /db\.rpc\(["']rim_e2e_relay_send_envelope["']/);
  assert.match(relay, /db\.rpc\(["']rim_e2e_users_share_scope["']/);
});

test('relay writes require an E2E-enabled scope and serialize with membership changes', () => {
  assert.match(migration, /c\.type = 'direct' and c\.is_secret is true/i);
  assert.match(migration, /c\.type = 'group' and c\.is_private is true/i);
  assert.match(migration, /c\.e2e_mode in \('pending', 'required'\)/i);
  assert.match(migration, /ch\.is_public is false/i);
  assert.match(migration, /ch\.e2e_mode in \('pending', 'required'\)/i);
  assert.match(migration, /for share of c/i);
  assert.match(migration, /for share of ch/i);
  assert.match(migration, /shared_e2e_enabled_scope_required/i);
});

test('peer identity/device metadata uses the same E2E-only scope definition', () => {
  const shareScope = migration.slice(migration.indexOf('create or replace function public.rim_e2e_users_share_scope'));
  assert.match(shareScope, /c\.is_secret is true/i);
  assert.match(shareScope, /c\.e2e_mode in \('pending', 'required'\)/i);
  assert.match(shareScope, /ch\.e2e_mode in \('pending', 'required'\)/i);
  assert.match(shareScope, /revoke all on function public\.rim_e2e_users_share_scope\(uuid, uuid\) from public, anon, authenticated/i);
});
