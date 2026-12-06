import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261206050357_rim_e2e_device_readiness_secret_direct_only.sql', import.meta.url), 'utf8');

test('direct device readiness is restricted to secret chats', () => {
  assert.match(migration, /select c\.type, c\.is_private, c\.is_secret/i);
  assert.match(migration, /p_scope_type = 'direct' and v_is_secret is not true/i);
  assert.match(migration, /e2e_requires_secret_direct_chat/i);
});

test('device readiness still requires authenticated membership for direct and group scopes', () => {
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /conversation_members cm[\s\S]*?cm\.user_id = v_actor/i);
  assert.match(migration, /conversation_access_denied/i);
  assert.match(migration, /invalid_direct_membership/i);
});

test('private groups and private channels retain their existing privacy and membership guards', () => {
  assert.match(migration, /e2e_requires_private_group/i);
  assert.match(migration, /e2e_requires_private_channel/i);
  assert.match(migration, /channel_members cm[\s\S]*?cm\.user_id = v_actor/i);
  assert.match(migration, /channel_access_denied/i);
});

test('readiness RPC remains authenticated-only with a pinned search_path', () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = pg_catalog, public, auth/i);
  assert.match(migration, /revoke all on function public\.rim_e2e_get_scope_device_readiness\(text, uuid\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.rim_e2e_get_scope_device_readiness\(text, uuid\) to authenticated/i);
});
