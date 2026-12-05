import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/migrations/20261205062548_rim_iteration_215_group_membership_serialization.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

function functionBody(name) {
  const start = compact.indexOf(`create or replace function public.${name}`);
  assert.notEqual(start, -1, `missing function ${name}`);
  const next = compact.indexOf('create or replace function', start + 1);
  return compact.slice(start, next === -1 ? compact.length : next);
}

test('owner transfer locks the group before checking current ownership', () => {
  const body = functionBody('rim_group_transfer_owner');
  assert.match(body, /from public\.conversations c where c\.id = p_conversation_id and c\.type = 'group' for update/);
  assert.match(body, /v_current_owner is distinct from v_actor/);
  assert.match(body, /from public\.conversation_members m where m\.conversation_id = p_conversation_id and m\.user_id = p_new_owner_id for update/);
  assert.match(body, /where id = p_conversation_id and created_by = v_actor/);
});

test('member removal serializes authorization and target-role checks', () => {
  const body = functionBody('rim_group_remove_member');
  assert.match(body, /from public\.conversations c where c\.id = p_conversation_id for update/);
  assert.match(body, /public\.rim_group_can_manage\(p_conversation_id\)/);
  assert.match(body, /from public\.conversation_members m where m\.conversation_id = p_conversation_id and m\.user_id = p_user_id for update/);
  assert.match(body, /v_target_role = 'owner'/);
});

test('group leave serializes the owner check with membership deletion', () => {
  const body = functionBody('rim_group_leave');
  assert.match(body, /from public\.conversations c where c\.id = p_conversation_id for update/);
  assert.match(body, /v_creator = v_actor/);
  assert.match(body, /delete from public\.conversation_members where conversation_id = p_conversation_id and user_id = v_actor/);
});

test('all replaced privileged RPCs keep an empty pinned search_path', () => {
  for (const name of ['rim_group_transfer_owner', 'rim_group_remove_member', 'rim_group_leave']) {
    const body = functionBody(name);
    assert.match(body, /security definer set search_path to ''/);
  }
});
