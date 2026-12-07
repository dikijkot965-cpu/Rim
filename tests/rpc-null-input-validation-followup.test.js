import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL(
  '../supabase/archive/unapplied/20261206_rpc_null_input_validation_followup.sql',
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

test('admin role mutation rejects NULL target and role before mutation', async () => {
  const body = await bodyFor('rim_admin_update_user_role');
  const targetGuard = body.indexOf('if p_user_id is null');
  const roleGuard = body.indexOf('if p_role is null or p_role not in');
  const mutation = body.indexOf('insert into public.app_user_roles');
  assert.ok(targetGuard >= 0 && roleGuard > targetGuard && mutation > roleGuard);
  assert.ok(body.includes("r.role = 'superadmin'"));
  assert.ok(body.includes('p_user_id = auth.uid()'));
});

test('channel role mutation rejects NULL identifiers and role before mutation', async () => {
  const body = await bodyFor('rim_channel_set_member_role');
  const channelGuard = body.indexOf('if p_channel_id is null');
  const userGuard = body.indexOf('if p_user_id is null');
  const roleGuard = body.indexOf('if p_role is null or p_role not in');
  const mutation = body.indexOf('update public.channel_members');
  assert.ok(channelGuard >= 0 && userGuard > channelGuard && roleGuard > userGuard && mutation > roleGuard);
  assert.ok(body.includes('v_owner_id <> auth.uid()'));
  assert.ok(body.includes('p_user_id = v_owner_id'));
  assert.ok(body.includes('for update'));
  assert.match(body, /where c\.id = p_channel_id\s+for update;/);
  assert.ok(body.includes("p_role not in ('admin', 'editor', 'subscriber')"));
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

test('channel invite RPC explicitly fails closed for pending or required E2E scopes', async () => {
  const body = await bodyFor('rim_channel_join_invite');
  const modeRead = body.indexOf('select c.e2e_mode');
  const e2eGuard = body.indexOf("in ('pending', 'required')");
  const membershipWrite = body.indexOf('insert into public.channel_members');
  assert.ok(modeRead >= 0 && e2eGuard > modeRead && membershipWrite > e2eGuard);
  assert.ok(body.includes('for update'));
});

test('follow-up replacements retain safe search_path and do not alter ACLs', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  assert.equal((executable.match(/create or replace function/gi) || []).length, 4);
  assert.ok(sql.toLowerCase().includes("set search_path to ''"));
  assert.ok(sql.toLowerCase().includes("set search_path to 'pg_catalog', 'public', 'auth'"));
  assert.doesNotMatch(executable, /^\s*(?:drop|alter|grant|revoke|truncate)\b/im);
});
