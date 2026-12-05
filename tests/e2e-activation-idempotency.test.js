import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261205092105_rim_e2e_activation_idempotency.sql', import.meta.url), 'utf8');

test('private group and channel E2E activation serializes on the parent scope row', () => {
  assert.equal((migration.match(/for update/gi) || []).length, 2);
  assert.match(migration, /conversation_members[\s\S]*?e2e_mode[\s\S]*?for update/i);
  assert.match(migration, /channel_members[\s\S]*?e2e_mode[\s\S]*?for update/i);
});

test('repeated activation of an already-required scope returns the current epoch without incrementing it', () => {
  assert.equal((migration.match(/already_active',\s*true/gi) || []).length, 2);
  assert.equal((migration.match(/e2e_epoch\s*=\s*coalesce\(e2e_epoch,\s*0\)\s*\+\s*1/gi) || []).length, 2);
  assert.equal((migration.match(/where id\s*=\s*p_scope_id\s+and e2e_mode\s*=\s*'pending'/gi) || []).length, 2);
});

test('activation is a pending-only transition and keeps authenticated-only execution', () => {
  assert.equal((migration.match(/e2e_scope_must_be_pending_before_activation/gi) || []).length, 2);
  assert.match(migration, /revoke all on function public\.rim_e2e_activate_scope\(text, uuid\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.rim_e2e_activate_scope\(text, uuid\) to authenticated/i);
  assert.match(migration, /set search_path = pg_catalog, public, auth/i);
});
