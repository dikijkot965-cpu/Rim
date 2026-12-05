import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/migrations/20261205062405_rim_iteration_214_e2e_private_channel_removal_guard.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('private E2E channel member deletion is blocked pending atomic key rotation', () => {
  assert.match(compact, /before delete on public\.channel_members/);
  assert.match(compact, /c\.is_public is false/);
  assert.match(compact, /c\.e2e_mode = 'required'/);
  assert.match(compact, /e2e_private_channel_member_removal_requires_atomic_key_rotation/);
});

test('channel guard uses a pinned SECURITY DEFINER trigger function', () => {
  assert.match(compact, /security definer set search_path to ''/);
  assert.match(compact, /revoke all on function private\.rim_guard_e2e_private_channel_member_removal\(\) from public, anon, authenticated/);
});

test('migration does not change channel membership or E2E state directly', () => {
  assert.doesNotMatch(compact, /update public\.channels|delete from public\.channel_members|insert into public\.channel_members/);
  assert.doesNotMatch(compact, /set e2e_mode = 'off'/);
});
