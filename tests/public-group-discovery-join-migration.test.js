import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const originalSql = readFileSync(new URL('../supabase/migrations/20261128053725_rim_iteration_183_public_group_discovery_join.sql', import.meta.url), 'utf8');
const hardeningSql = readFileSync(new URL('../supabase/migrations/20261218193024_rim_public_group_secret_scope_guard.sql', import.meta.url), 'utf8');
const directoryRpcSql = readFileSync(new URL('../supabase/migrations/20261218194317_rim_public_group_directory_read_rpc.sql', import.meta.url), 'utf8');
const privacyIntegration = readFileSync(new URL('./sql/public-group-discovery-privacy.integration.sql', import.meta.url), 'utf8');

test('the original public join RPC is idempotent and rejects private, E2E and banned scopes', () => {
  assert.match(originalSql, /rim_group_join_public\(p_conversation_id uuid\)/i);
  assert.match(originalSql, /v_group\.is_private/i);
  assert.match(originalSql, /v_group\.e2e_mode/i);
  assert.match(originalSql, /rim_zladen_bans/i);
  assert.match(originalSql, /on conflict\(conversation_id,user_id\) do nothing/i);
  assert.match(originalSql, /grant execute on function public\.rim_group_join_public\(uuid\) to authenticated/i);
});

test('the active conversations read policy excludes secret and pending/required E2E groups from public discovery', () => {
  assert.match(hardeningSql, /drop policy if exists conversations_read_access on public\.conversations/i);
  assert.match(hardeningSql, /create policy conversations_read_access[\s\S]*?for select\s+to authenticated/i);
  assert.match(hardeningSql, /public\.is_conversation_member\(id\)/i);
  assert.match(hardeningSql, /is_private\s*=\s*false/i);
  assert.match(hardeningSql, /is_secret\s+is\s+not\s+true/i);
  assert.match(hardeningSql, /coalesce\(e2e_mode,\s*'off'\)\s+not in\s*\('pending',\s*'required'\)/i);
  assert.match(hardeningSql, /created_by\s*=\s*\(select auth\.uid\(\)\)/i);
});

test('the public join RPC independently rejects secret and E2E scopes and retains group-ban checks', () => {
  assert.match(hardeningSql, /if v_group\.is_secret is true then/i);
  assert.match(hardeningSql, /coalesce\(v_group\.e2e_mode,\s*'off'\)\s+in\s*\('pending',\s*'required'\)/i);
  assert.match(hardeningSql, /from public\.rim_zladen_bans/i);
  assert.match(hardeningSql, /for update/i);
  assert.match(hardeningSql, /on conflict\s*\(conversation_id,\s*user_id\) do nothing/i);
  assert.match(hardeningSql, /set search_path\s*=\s*''/i);
  assert.match(hardeningSql, /revoke all on function public\.rim_group_join_public\(uuid\) from public, anon/i);
  assert.match(hardeningSql, /grant execute on function public\.rim_group_join_public\(uuid\) to authenticated/i);
});

test('PostgreSQL integration covers public RLS visibility, creator/member exceptions and RPC join rejection', () => {
  assert.match(privacyIntegration, /SET ROLE authenticated/i);
  assert.match(privacyIntegration, /secret group must not be publicly discoverable/i);
  assert.match(privacyIntegration, /existing member must retain access/i);
  assert.match(privacyIntegration, /creator must retain access/i);
  assert.match(privacyIntegration, /secret group join must be rejected/i);
  assert.match(privacyIntegration, /pending E2E group join must be rejected/i);
});

test('the public directory uses a minimal authenticated-only SECURITY DEFINER projection', () => {
  assert.match(directoryRpcSql, /create or replace function public\.rim_group_directory_list/i);
  assert.match(directoryRpcSql, /returns table\s*\([\s\S]*?is_member boolean/i);
  assert.match(directoryRpcSql, /security definer[\s\S]*?set search_path = ''/i);
  assert.match(directoryRpcSql, /v_user_id := auth\.uid\(\)/i);
  assert.match(directoryRpcSql, /conversation\.is_private = false[\s\S]*?conversation\.is_secret = false/i);
  assert.match(directoryRpcSql, /not in\s*\('pending',\s*'required'\)/i);
  assert.match(directoryRpcSql, /least\(greatest\(coalesce\(p_limit, 100\), 1\), 100\)/i);
  assert.match(directoryRpcSql, /least\(greatest\(coalesce\(p_offset, 0\), 0\), 10000\)/i);
  assert.match(directoryRpcSql, /order by conversation\.created_at desc, conversation\.id desc/i);
  assert.match(directoryRpcSql, /revoke all on function public\.rim_group_directory_list\(text, integer, integer\) from public, anon/i);
  assert.match(directoryRpcSql, /grant execute on function public\.rim_group_directory_list\(text, integer, integer\) to authenticated/i);
  assert.match(privacyIntegration, /direct SELECT on conversations/i);
  assert.match(privacyIntegration, /rim_group_directory_list\(NULL, 100, 0\)/i);
});
