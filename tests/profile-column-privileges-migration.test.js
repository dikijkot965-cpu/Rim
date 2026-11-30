import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261130053545_rim_iteration_194_profile_column_privileges.sql'),
  'utf8'
);

test('profile migration removes broad grants and preserves only safe client writes', () => {
  assert.match(migration, /revoke all on table public\.profiles from anon, authenticated/i);
  assert.match(migration, /grant insert \(id, username, display_name\)/i);
  assert.match(migration, /grant update \([\s\S]*?username[\s\S]*?show_online[\s\S]*?\) on table public\.profiles to authenticated/i);
  assert.match(migration, /create policy "Users insert own profile"[\s\S]*?with check \(id = \(select auth\.uid\(\)\)\)/i);
  assert.doesNotMatch(migration, /grant update \([\s\S]*?member_number|grant update \([\s\S]*?created_at/i);
});
