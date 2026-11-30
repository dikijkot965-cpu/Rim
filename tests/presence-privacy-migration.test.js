import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261130053215_rim_iteration_193_presence_privacy_enforcement.sql'),
  'utf8'
);

test('presence privacy is enforced by a database trigger, not only the UI', () => {
  assert.match(migration, /if new\.show_online is false then\s+new\.last_seen_at := null/i);
  assert.match(migration, /before insert or update of show_online, last_seen_at/i);
  assert.match(migration, /update public\.profiles\s+set last_seen_at = null\s+where show_online is false/i);
  assert.match(migration, /security invoker/i);
});
