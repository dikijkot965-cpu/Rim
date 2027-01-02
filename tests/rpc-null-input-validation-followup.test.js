import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL(
  '../supabase/migrations/20270102062304_rim_security_definer_null_input_and_e2e_invite_guards.sql',
  import.meta.url
);

async function bodyFor(name) {
  const sql = await readFile(migrationPath, 'utf8');
  const start = sql.toLowerCase().indexOf('create or replace function public.' + name.toLowerCase() + '(');
  assert.ok(start >= 0, name + ' replacement must be present');
  const end = sql.indexOf('$function$;', start);
  assert.ok(end > start, name + ' function terminator must be present');
  return sql.slice(start, end + '$function$;'.length).toLowerCase();
}

test('friend request RPC rejects unauthenticated callers and NULL identifiers/actions', async () => {
  const body = await bodyFor('app_respond_friend_request');
  const callerGuard = body.indexOf('if auth.uid() is null');
  const idGuard = body.indexOf('if p_request_id is null');
  const actionGuard = body.indexOf('if p_action is null or p_action not in');
  const read = body.indexOf('select * into v_request');
  assert.ok(callerGuard >= 0 && idGuard > callerGuard && actionGuard > idGuard && read > actionGuard);
  assert.ok(body.includes("when p_action = 'accept' then 'accepted'"));
});

test('channel moderation rejects NULL identifiers/actions before locking or mutation', async () => {
  const body = await bodyFor('rim_channel_moderate_member');
  const channelGuard = body.indexOf('if p_channel_id is null');
  const userGuard = body.indexOf('if p_user_id is null');
  const actionGuard = body.indexOf('if p_action is null or p_action not in');
  const lock = body.indexOf('for update');
  assert.ok(channelGuard >= 0 && userGuard > channelGuard && actionGuard > userGuard && lock > actionGuard);
  assert.ok(body.includes("p_action not in ('ban', 'mute', 'kick', 'unban', 'unmute')"));
});

test('admin role mutation rejects NULL target and role before mutation', async () => {
  const body = await bodyFor('rim_admin_update_user_role');
  const targetGuard = body.indexOf('if p_user_id is null');
  const roleGuard = body.indexOf('if p_role is null or p_role not in');
  const mutation = body.indexOf('insert into public.app_user_roles');
  assert.ok(targetGuard >= 0 && roleGuard > targetGuard && mutation > roleGuard);
  assert.ok(body.includes("r.role = 'superadmin'"));
  assert.ok(body.includes('p_user_id = auth.uid()'));
});

test('channel role mutation rejects NULL identifiers and preserves the live role contract', async () => {
  const body = await bodyFor('rim_channel_set_member_role');
  const channelGuard = body.indexOf('if p_channel_id is null');
  const userGuard = body.indexOf('if p_user_id is null');
  const roleGuard = body.indexOf('if p_role is null or p_role not in');
  const mutation = body.indexOf('update public.channel_members');
  assert.ok(channelGuard >= 0 && userGuard > channelGuard && roleGuard > userGuard && mutation > roleGuard);
  assert.ok(body.includes('v_owner_id <> auth.uid()'));
  assert.ok(body.includes('p_user_id = v_owner_id'));
  assert.ok(body.includes("p_role not in ('admin', 'moderator', 'subscriber')"));
});

test('bot runtime rejects NULL bot id and state before selecting or writing', async () => {
  const body = await bodyFor('rim_bot_request_runtime');
  const botGuard = body.indexOf('if p_bot_id is null');
  const stateGuard = body.indexOf('if p_desired_state is null or p_desired_state not in');
  const read = body.indexOf('select owner_id');
  const mutation = body.indexOf('insert into public.rim_bot_runtime_state');
  assert.ok(botGuard >= 0 && stateGuard > botGuard && read > stateGuard && mutation > read);
  assert.ok(body.includes('owner_id = auth.uid()'));
});

test('channel invite RPC rejects pending/required E2E scopes before membership insertion', async () => {
  const body = await bodyFor('rim_channel_join_invite');
  const modeRead = body.indexOf('select c.e2e_mode');
  const e2eGuard = body.indexOf("in ('pending', 'required')");
  const membershipWrite = body.indexOf('insert into public.channel_members');
  assert.ok(modeRead >= 0 && e2eGuard > modeRead && membershipWrite > e2eGuard);
  assert.ok(body.includes('for update'));
});

test('replacements retain constrained search_path and do not rewrite function ACLs', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.equal((executable.match(/create or replace function/gi) || []).length, 6);
  assert.ok(sql.toLowerCase().includes("set search_path to ''"));
  assert.ok(sql.toLowerCase().includes("set search_path to 'pg_catalog', 'public', 'auth'"));
  assert.ok(sql.toLowerCase().includes("set search_path to 'pg_catalog', 'public', 'pg_temp'"));
  assert.doesNotMatch(executable, /^\s*(?:drop|alter|grant|revoke|truncate)\b/im);
});
