import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20270101130000_rim_group_member_block_consent.sql', import.meta.url), 'utf8');

test('group membership inserts reject blocked relationships in either direction', () => {
  assert.match(migration, /before insert on public\.conversation_members/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /b\.blocker_id = v_actor and b\.blocked_id = new\.user_id/i);
  assert.match(migration, /b\.blocker_id = new\.user_id and b\.blocked_id = v_actor/i);
  assert.match(migration, /GROUP_MEMBER_BLOCKED/);
  assert.match(migration, /existing members[\\s\\S]*?from public\\.conversation_members/i);
});

test('group block guard preserves self-join, trusted maintenance and direct-chat paths', () => {
  assert.match(migration, /v_actor is null or v_actor = new\.user_id/i);
  assert.match(migration, /if v_type <> 'group' then return new;/i);
  assert.match(migration, /security definer\s+set search_path to ''/i);
  assert.match(migration, /revoke all on function private\.rim_guard_group_member_block_consent\(\)/i);
});
