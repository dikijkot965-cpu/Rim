import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261205093655_rim_e2e_channel_member_identity_guard.sql', import.meta.url), 'utf8');

test('channel membership guard covers inserts and identity-changing updates', () => {
  assert.match(migration, /before insert or update of channel_id, user_id on public\.channel_members/i);
  assert.match(migration, /old\.channel_id is distinct from new\.channel_id/i);
  assert.match(migration, /channel_membership_channel_immutable/i);
});

test('identity updates retain E2E parent-row locking and pending/required checks', () => {
  assert.match(migration, /from public\.channels c where c\.id = new\.channel_id for update/i);
  assert.match(migration, /coalesce\(v_mode, 'off'\) in \('pending', 'required'\)/i);
  assert.match(migration, /e2e_channel_member_add_requires_device_verification/i);
});

test('guard remains a non-callable internal trigger function for API roles', () => {
  assert.match(migration, /security definer set search_path to ''/i);
  assert.match(migration, /revoke all on function private\.rim_guard_e2e_channel_member_add\(\) from public, anon, authenticated/i);
});
