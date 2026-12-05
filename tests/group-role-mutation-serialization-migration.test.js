import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/migrations/20261205062828_rim_iteration_216_group_role_mutation_serialization.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('group role mutation locks the group before checking manager permissions', () => {
  assert.match(compact, /from public\.conversations c where c\.id = p_conversation_id for update/);
  assert.match(compact, /public\.rim_group_can_manage\(p_conversation_id\)/);
});

test('role mutation locks the target member and preserves owner role', () => {
  assert.match(compact, /from public\.conversation_members m where m\.conversation_id = p_conversation_id and m\.user_id = p_user_id for update/);
  assert.match(compact, /v_target_role = 'owner'/);
  assert.match(compact, /set role = p_role where conversation_id = p_conversation_id and user_id = p_user_id/);
});

test('role input is explicitly validated and RPC remains SECURITY DEFINER', () => {
  assert.match(compact, /p_role is null or p_role not in \('admin', 'member'\)/);
  assert.match(compact, /security definer set search_path to ''/);
});
