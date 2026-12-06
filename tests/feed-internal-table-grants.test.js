import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261206083958_rim_feed_internal_table_select_revoke.sql', import.meta.url), 'utf8');

test('internal feed moderation and ranking tables are not readable by authenticated clients', () => {
  assert.match(migration, /revoke select on table\s+public\.rim_feed_moderation_queue,\s+public\.rim_feed_ranking_config\s+from authenticated;/i);
});

test('the migration does not revoke service-role access or alter RLS policies', () => {
  assert.doesNotMatch(migration, /from\s+service_role/i);
  assert.doesNotMatch(migration, /drop policy|disable row level security/i);
});
