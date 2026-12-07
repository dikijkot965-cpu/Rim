import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = new URL(
  '../supabase/archive/unapplied/20261207_channel_membership_identity_guard.sql',
  import.meta.url
);

test('membership identity is immutable on UPDATE', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  const body = sql.toLowerCase();
  assert.match(body, /old\.channel_id is distinct from new\.channel_id/);
  assert.match(body, /old\.user_id is distinct from new\.user_id/);
  assert.match(body, /channel_membership_identity_immutable/);
});

test('existing E2E join gate and channel-row serialization are preserved', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /where c\.id = new\.channel_id\s+for update;/i);
  assert.match(sql, /coalesce\(v_mode, 'off'\) in \('pending', 'required'\)/i);
  assert.match(sql, /e2e_channel_member_add_requires_device_verification/);
  assert.match(sql, /not \(new\.user_id = v_owner and \(v_existing or not v_any_member\)\)/i);
});

test('proposal replaces only the existing trigger function and leaves trigger DDL and grants untouched', async () => {
  const sql = await readFile(migrationPath, 'utf8');
  assert.match(sql, /create or replace function private\.rim_guard_e2e_channel_member_add/i);
  assert.doesNotMatch(sql, /^\s*(?:create|drop)\s+trigger\b/im);
  assert.doesNotMatch(sql, /^\s*(?:grant|revoke|alter)\b/im);
  assert.doesNotMatch(sql, /\b(?:truncate|delete from|drop table)\b/i);
});
