import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261205092609_rim_e2e_scope_transition_locking.sql', import.meta.url), 'utf8');

test('E2E enable requests lock the target group or private-channel row', () => {
  assert.equal((migration.match(/for update/gi) || []).length, 4);
  assert.match(migration, /from public\.conversations c[\s\S]*?for update/i);
  assert.match(migration, /from public\.channels c[\s\S]*?for update/i);
});

test('membership removal guards lock the same parent rows before checking E2E mode', () => {
  const groupGuard = migration.slice(migration.indexOf('function private.rim_guard_e2e_group_member_removal'));
  const channelGuard = migration.slice(migration.indexOf('function private.rim_guard_e2e_private_channel_member_removal'));
  assert.match(groupGuard, /from public\.conversations c[\s\S]*?for update[\s\S]*?if v_mode = 'required'/i);
  assert.match(channelGuard, /from public\.channels c[\s\S]*?for update[\s\S]*?if v_mode = 'required'/i);
});

test('E2E request RPC checks manager membership after acquiring the scope lock', () => {
  const request = migration.slice(0, migration.indexOf('create or replace function private.rim_guard_e2e_group_member_removal'));
  assert.match(request, /for update[\s\S]*?if not exists \(select 1 from public\.conversation_members/i);
  assert.match(request, /for update[\s\S]*?if not exists \(select 1 from public\.channel_members/i);
  assert.match(request, /where id = p_scope_id and e2e_mode = 'off'/i);
  assert.match(request, /e2e_scope_already_required/i);
});
