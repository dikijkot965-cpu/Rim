import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261206074102_rim_e2e_activation_null_scope_type_guard.sql', import.meta.url), 'utf8');

test('E2E activation rejects NULL scope type before choosing a scope branch', () => {
  assert.match(migration, /if p_scope_id is null or p_scope_type is null or p_scope_type not in \('group', 'private_channel'\) then/i);
  assert.match(migration, /raise exception 'invalid_e2e_scope' using errcode = '22023'/i);
  assert.ok(migration.indexOf('p_scope_type is null') < migration.indexOf("if p_scope_type = 'group'"));
});

test('the activation RPC retains authentication and manager checks', () => {
  assert.match(migration, /if v_user is null then raise exception 'authentication_required'/i);
  assert.match(migration, /e2e_requires_private_group_manager/i);
  assert.match(migration, /e2e_requires_private_channel_manager/i);
  assert.match(migration, /rim_e2e_activation_context/i);
});
