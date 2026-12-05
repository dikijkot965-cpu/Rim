import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('group invite-code RPC is manager-scoped and pins its privileged search path', async () => {
  const sql = await read('../supabase/migrations/20261205074505_rim_group_invite_code_manager_rpc.sql');
  assert.match(sql, /create or replace function public\.rim_group_get_invite_code\(p_conversation_id uuid\)/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path\s*=\s*''/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.match(sql, /public\.rim_group_can_manage\(p_conversation_id\)/i);
  assert.match(sql, /revoke all on function public\.rim_group_get_invite_code\(uuid\) from public/i);
  assert.match(sql, /revoke all on function public\.rim_group_get_invite_code\(uuid\) from anon/i);
  assert.match(sql, /grant execute on function public\.rim_group_get_invite_code\(uuid\) to authenticated/i);
});

test('application group settings fetch invite code only through the manager RPC', async () => {
  const repository = await read('../src/infrastructure/supabase/group-repository.js');
  const conversationRepository = await read('../src/infrastructure/supabase/conversation-repository.js');
  const legacyGroups = await read('../assets/js/legacy/20-rim-update-groups.js');

  assert.match(repository, /rpc\('rim_group_get_invite_code'/);
  assert.doesNotMatch(repository, /select\(['"]invite_code['"]\)/);
  assert.doesNotMatch(conversationRepository, /invite_code/);
  assert.match(legacyGroups, /rpc\('rim_group_get_invite_code'/);
  assert.doesNotMatch(legacyGroups, /from\(['"]conversations['"]\)\.select\(['"]\*['"]\)/);
});

test('legacy conversation hydration no longer requests every conversation column', async () => {
  const legacyCore = await read('../assets/js/legacy/18-rim-update-core.js');
  const legacyArchitecture = await read('../assets/js/legacy/24-rim-architecture-rebuild-2026-11-05.js');

  assert.doesNotMatch(legacyCore, /from\(['"]conversations['"]\)\.select\(['"]\*['"]\)/);
  assert.doesNotMatch(legacyArchitecture, /from\(['"]conversations['"]\)\.select\(['"]\*['"]\)/);
});

test('conversation invite-code column restriction preserves only non-secret column grants', async () => {
  const sql = await read('../supabase/migrations/20261205075103_rim_conversations_invite_code_column_restriction.sql');
  assert.match(sql, /revoke select on table public\.conversations from authenticated/i);
  assert.match(sql, /grant select\s*\([\s\S]*?\) on table public\.conversations to authenticated/i);
  const executableSql = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(executableSql, /\binvite_code\b/i);
  assert.match(sql, /direct_key/i);
  assert.match(sql, /e2e_protocol/i);
  assert.match(sql, /is_secret/i);
});
