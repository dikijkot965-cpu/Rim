import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/migrations/20261205062300_rim_iteration_213_e2e_group_membership_removal_guard.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('E2E group membership deletion is blocked until atomic key rotation exists', () => {
  assert.match(compact, /before delete on public\.conversation_members/);
  assert.match(compact, /c\.type = 'group'/);
  assert.match(compact, /c\.e2e_mode = 'required'/);
  assert.match(compact, /e2e_group_member_removal_requires_atomic_key_rotation/);
});

test('guard function is SECURITY DEFINER with an empty pinned search_path', () => {
  assert.match(compact, /security definer set search_path to ''/);
  assert.match(compact, /revoke all on function private\.rim_guard_e2e_group_member_removal\(\) from public, anon, authenticated/);
});

test('migration does not downgrade E2E or mutate membership data itself', () => {
  assert.doesNotMatch(compact, /update public\.conversations|delete from public\.conversation_members|insert into public\.conversation_members/);
  assert.doesNotMatch(compact, /set e2e_mode = 'off'/);
});
