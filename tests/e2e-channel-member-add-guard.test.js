import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261205092854_rim_e2e_channel_member_add_guard.sql', import.meta.url), 'utf8');

test('private-channel E2E membership guard runs before every channel_members insert', () => {
  assert.match(migration, /before insert on public\.channel_members/i);
  assert.match(migration, /for update/i);
  assert.match(migration, /coalesce\(v_mode, 'off'\) in \('pending', 'required'\)/i);
  assert.match(migration, /e2e_channel_member_add_requires_device_verification/i);
});

test('E2E channel creation may add its owner as the first member but blocks other additions', () => {
  assert.match(migration, /new\.user_id = v_owner and \(v_existing or not v_any_member\)/i);
  assert.match(migration, /exists \(select 1 from public\.channel_members m where m\.channel_id = new\.channel_id and m\.user_id = new\.user_id\)/i);
  assert.match(migration, /exists \(select 1 from public\.channel_members m where m\.channel_id = new\.channel_id\)/i);
});

test('channel membership guard function is inaccessible to API roles directly', () => {
  assert.match(migration, /security definer set search_path to ''/i);
  assert.match(migration, /revoke all on function private\.rim_guard_e2e_channel_member_add\(\) from public, anon, authenticated/i);
});
