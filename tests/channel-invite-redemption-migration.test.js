import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/archive/unapplied/20261205101500_rim_iteration_210_channel_invite_redemption_guard.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('channel invite RPC is authenticated, parameter-bounded and search-path pinned', () => {
  assert.match(compact, /create or replace function public\.rim_channel_join_invite\(p_code text\)/);
  assert.match(compact, /security definer set search_path = ''/);
  assert.match(compact, /v_actor uuid := auth\.uid\(\)/);
  assert.match(compact, /pg_catalog\.length\(p_code\) not between 1 and 128/);
  assert.doesNotMatch(compact, /execute\s+/);
});

test('invite redemptions serialize both the invite counter and same-user channel joins', () => {
  assert.match(compact, /from public\.channel_invite_links i where i\.invite_code = p_code for update/);
  assert.match(compact, /pg_catalog\.pg_advisory_xact_lock/);
  assert.match(compact, /pg_catalog\.hashtextextended\(v_channel_id::text \|\| ':' \|\| v_actor::text, 0\)/);
});

test('active channel bans are enforced before idempotent membership return', () => {
  const ban = compact.indexOf("m.action = 'ban'");
  const member = compact.indexOf('from public.channel_members m where m.channel_id = v_channel_id and m.user_id = v_actor');
  const usage = compact.indexOf('set uses_count = i.uses_count + 1');
  assert.ok(ban >= 0 && member > ban && usage > member);
  assert.match(compact, /m\.expires_at is null or m\.expires_at > pg_catalog\.statement_timestamp\(\)/);
});

test('existing members do not consume invite uses; new members consume only after validity checks', () => {
  const member = compact.indexOf('from public.channel_members m where m.channel_id = v_channel_id and m.user_id = v_actor');
  const validity = compact.indexOf('if v_revoked');
  const usage = compact.indexOf('set uses_count = i.uses_count + 1');
  const insert = compact.indexOf('insert into public.channel_members');
  assert.ok(member >= 0 && validity > member && usage > validity && insert > usage);
  assert.match(compact, /on conflict \(channel_id, user_id\) do nothing/);
  assert.match(compact, /if not found then raise exception/);
});

test('channel invite replacement remains staged and is not in the production migration ledger', () => {
  assert.match(sql, /status:\s*unapplied/i);
  assert.ok(migrationPath.startsWith('supabase/archive/unapplied/'));
  assert.ok(!migrationPath.startsWith('supabase/migrations/'));
});


test('private-group invite redemption enforces bans and refuses unprovisioned E2E membership', () => {
  const groupJoin = compact.slice(compact.indexOf('create or replace function public.rim_group_join_invite'));
  assert.match(groupJoin, /from public\.conversations c where c\.type = 'group' and c\.invite_code = p_code for update/);
  assert.match(groupJoin, /from public\.rim_zladen_bans b where b\.conversation_id = v_group_id and b\.user_id = v_actor/);
  assert.match(groupJoin, /coalesce\(v_e2e_mode, 'off'\) in \('pending', 'required'\)/);
  assert.ok(groupJoin.indexOf('public.rim_zladen_bans') < groupJoin.indexOf('insert into public.conversation_members'));
  assert.ok(groupJoin.indexOf("coalesce(v_e2e_mode, 'off')") < groupJoin.indexOf('insert into public.conversation_members'));
});

test('administrator group-add path cannot bypass bans or E2E device readiness', () => {
  const groupAdd = compact.slice(compact.indexOf('create or replace function public.rim_group_add_member'));
  assert.match(groupAdd, /where c\.id = p_conversation_id and c\.type = 'group' for update/);
  assert.match(groupAdd, /public\.rim_group_can_manage\(p_conversation_id\)/);
  assert.match(groupAdd, /from public\.rim_zladen_bans b where b\.conversation_id = p_conversation_id and b\.user_id = v_target/);
  assert.match(groupAdd, /coalesce\(v_e2e_mode, 'off'\) in \('pending', 'required'\)/);
  assert.ok(groupAdd.indexOf('public.rim_zladen_bans') < groupAdd.indexOf('insert into public.conversation_members'));
  assert.ok(groupAdd.indexOf("coalesce(v_e2e_mode, 'off')") < groupAdd.indexOf('insert into public.conversation_members'));
});


test('ordinary channel joins and invite redemptions share one actor/channel lock', () => {
  const ordinaryJoin = compact.slice(compact.indexOf('create or replace function public.rim_channel_join('));
  assert.match(ordinaryJoin, /pg_catalog\.pg_advisory_xact_lock/);
  assert.match(ordinaryJoin, /pg_catalog\.hashtextextended\(p_channel_id::text \|\| ':' \|\| v_actor::text, 0\)/);
  assert.ok(ordinaryJoin.indexOf('pg_catalog.pg_advisory_xact_lock') < ordinaryJoin.indexOf('insert into public.channel_members'));
  assert.match(compact, /hashtextextended\(v_channel_id::text \|\| ':' \|\| v_actor::text, 0\)/);
});
