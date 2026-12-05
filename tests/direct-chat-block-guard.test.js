import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('start_direct_chat rejects blocks in either direction before creating a conversation', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261205083315_rim_direct_chat_block_guard.sql', import.meta.url), 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  const guardIndex = executable.indexOf('if exists (');
  const insertIndex = executable.indexOf('insert into public.conversations');

  assert.match(executable, /create or replace function public\.start_direct_chat\(other_user uuid\)/i);
  assert.match(executable, /security definer\s+set search_path to ''/i);
  assert.match(executable, /from public\.user_blocks b/i);
  assert.match(executable, /b\.blocker_id = current_user_id and b\.blocked_id = other_user/i);
  assert.match(executable, /b\.blocker_id = other_user and b\.blocked_id = current_user_id/i);
  assert.match(executable, /raise exception 'DIRECT_MESSAGE_BLOCKED' using errcode = '42501'/i);
  assert.ok(guardIndex >= 0 && insertIndex > guardIndex, 'block guard must execute before inserting the conversation');
});

test('direct-chat block guard preserves idempotent pair creation after validation', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261205083315_rim_direct_chat_block_guard.sql', import.meta.url), 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  const guardIndex = executable.indexOf("raise exception 'DIRECT_MESSAGE_BLOCKED'");
  const conversationInsertIndex = executable.indexOf('insert into public.conversations');
  const memberInsertIndex = executable.indexOf('insert into public.conversation_members');

  assert.ok(guardIndex >= 0 && conversationInsertIndex > guardIndex);
  assert.ok(memberInsertIndex > conversationInsertIndex);
  assert.match(executable, /on conflict\s*\(direct_key\)\s*do nothing/i);
});
