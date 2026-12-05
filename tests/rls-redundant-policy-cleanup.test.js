import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migrationPath = '../supabase/migrations/20261205085253_rim_remove_redundant_rls_policies.sql';

test('RLS cleanup removes only redundant permissive policy branches', async () => {
  const sql = await readFile(new URL(migrationPath, import.meta.url), 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  const expectedDrops = [
    'rim_ad_targets_read_authenticated',
    'bulletin_update_owner_pending_or_admin',
    'user_reports_select_moderator',
    'user_reports_update_moderator'
  ];

  for (const policy of expectedDrops) {
    assert.match(executable, new RegExp('drop policy if exists ' + policy + ' on public\\.', 'i'));
  }

  assert.equal((executable.match(/drop policy if exists/gi) || []).length, expectedDrops.length);
});
