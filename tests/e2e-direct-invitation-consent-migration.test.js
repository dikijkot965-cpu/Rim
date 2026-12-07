import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/archive/unapplied/20261207010000_rim_e2e_direct_invitation_consent_guard.sql', import.meta.url), 'utf8');

test('secret direct message inserts are rejected until recipient consent exists', () => {
  assert.match(migration, /create or replace function private\.rim_guard_secret_direct_invitation_message/i);
  assert.match(migration, /before insert or update of body, encryption_version, encrypted_payload, conversation_id on public\.chat_messages/i);
  assert.match(migration, /rim_e2e_direct_invitation_acceptances/i);
  assert.match(migration, /'can_accept'/i);
  assert.match(migration, /'can_cancel'/i);
  assert.match(migration, /'can_decline'/i);
  assert.match(migration, /has_unexpired_pair_relay_envelopes/i);
  assert.match(migration, /v_has_messages boolean/i);
  assert.match(migration, /'has_messages', v_has_messages/i);
  assert.match(migration, /creator_member\.user_id = v_creator/i);
  assert.match(migration, /can_cancel', v_actor = v_creator.*and not v_has_messages/i);
  assert.match(migration, /can_decline', v_actor = v_peer.*and not v_has_messages/i);
  assert.match(migration, /direct_e2e_invitation_has_relay_envelopes/i);
  assert.match(migration, /expires_at > now\(\)/i);
  assert.match(migration, /secret_direct_invitation_pending/i);
  assert.match(migration, /secret_direct_e2e_mode_invalid/i);
  assert.match(migration, /for share/i);
  assert.match(migration, /rim_e2e_get_scope_device_readiness[\s\S]*?direct_e2e_invitation_pending/i);
  assert.match(migration, /rim_e2e_assert_shared_scope_membership[\s\S]*?rim_e2e_direct_invitation_acceptances/i);
  assert.match(migration, /rim_e2e_users_share_scope[\s\S]*?rim_e2e_direct_invitation_acceptances/i);
});

test('acceptance serializes against cancellation and decline', () => {
  assert.match(migration, /rim_e2e_accept_direct_invitation[\s\S]*?for update/i);
  assert.match(migration, /rim_e2e_cancel_direct_invitation[\s\S]*?for update/i);
  assert.match(migration, /rim_e2e_decline_direct_invitation[\s\S]*?for update/i);
  assert.match(migration, /direct_e2e_invitation_already_accepted/i);
});

test('cancel and decline delete only unaccepted empty invitations', () => {
  assert.match(migration, /not_direct_e2e_invitation_creator/i);
  assert.match(migration, /direct_e2e_invitation_not_found/i);
  assert.match(migration, /direct_e2e_invitation_has_messages/i);
  assert.match(migration, /delete from public\.conversations/i);
  assert.match(migration, /get diagnostics v_deleted = row_count/i);
});

test('invitation RPC privileges are restricted to authenticated users', () => {
  assert.match(migration, /revoke all on function public\.rim_e2e_accept_direct_invitation\(uuid\) from public, anon/i);
  assert.match(migration, /revoke all on function public\.rim_e2e_cancel_direct_invitation\(uuid\) from public, anon/i);
  assert.match(migration, /revoke all on function public\.rim_e2e_decline_direct_invitation\(uuid\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.rim_e2e_accept_direct_invitation\(uuid\) to authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_e2e_cancel_direct_invitation\(uuid\) to authenticated/i);
  assert.match(migration, /grant execute on function public\.rim_e2e_decline_direct_invitation\(uuid\) to authenticated/i);
  assert.doesNotMatch(migration, /grant execute on function public\.rim_e2e_users_share_scope\(uuid,uuid\) to authenticated/i);
});
