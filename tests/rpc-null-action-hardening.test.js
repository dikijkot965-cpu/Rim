import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL(
  '../supabase/archive/unapplied/20261206235000_rim_rpc_null_action_validation.sql',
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

test('friend-request RPC rejects missing identity, request id, and NULL/unknown actions before mutation', async () => {
  const body = await bodyFor('app_respond_friend_request');
  const authGuard = body.indexOf('if auth.uid() is null');
  const requestGuard = body.indexOf('if p_request_id is null');
  const actionGuard = body.indexOf("if p_action is null or p_action not in ('accept', 'reject')");
  const firstMutation = body.indexOf('update public.friend_requests');

  assert.ok(authGuard >= 0 && requestGuard > authGuard && actionGuard > requestGuard);
  assert.ok(firstMutation > actionGuard, 'all required input guards must precede mutation');
  assert.match(body, /for update/);
  assert.match(body, /v_request\.receiver_id <> auth\.uid\(\)/);
  assert.match(body, /on conflict do nothing/);
  assert.match(body, /security definer/);
  assert.match(body, /set search_path to 'public'/);
});

test('channel moderation RPC rejects NULL identifiers and actions before authorization or mutation', async () => {
  const body = await bodyFor('rim_channel_moderate_member');
  const authGuard = body.indexOf('if auth.uid() is null');
  const channelGuard = body.indexOf('if p_channel_id is null');
  const userGuard = body.indexOf('if p_user_id is null');
  const actionGuard = body.indexOf("if p_action is null or p_action not in ('ban', 'mute', 'kick', 'unban', 'unmute')");
  const firstMutation = body.indexOf('insert into public.channel_member_moderation');

  assert.ok(authGuard >= 0 && channelGuard > authGuard && userGuard > channelGuard && actionGuard > userGuard);
  assert.ok(firstMutation > actionGuard, 'all required input guards must precede mutation');
  assert.match(body, /where id = p_channel_id\s+for update;/);
  assert.ok(body.includes('and user_id = auth.uid()'));
  assert.match(body, /coalesce\(v_role, ''\) not in \('admin', 'moderator'\)/);
  assert.match(body, /p_user_id = v_owner/);
  assert.match(body, /p_duration_hours > 8760/);
  assert.match(body, /security definer/);
  assert.match(body, /set search_path to ''/);
});

test('staged RPC hardening migration is explicitly non-destructive and does not alter grants', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  assert.equal((executable.match(/create or replace function/gi) || []).length, 2);
  assert.doesNotMatch(executable, /^\s*(?:drop|alter|grant|revoke|truncate)\b/im);
  assert.doesNotMatch(executable, /\b(?:delete from|update)\s+(?:public\.)?(?:auth\.|storage\.)/i);
});
