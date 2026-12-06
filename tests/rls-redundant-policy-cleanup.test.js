import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const paths = [
  '../supabase/migrations/20261206084325_rim_rls_redundant_policy_cleanup.sql',
  '../supabase/migrations/20261206084413_rim_rls_redundant_policy_cleanup_v2.sql',
  '../supabase/migrations/20261206084432_rim_rls_redundant_policy_cleanup_v3.sql',
  '../supabase/migrations/20261206085634_rim_rls_redundant_user_achievements_read_policy_cleanup.sql'
];
const migrations = await Promise.all(paths.map(path => readFile(new URL(path, import.meta.url), 'utf8')));
const sql = migrations.join('\n');

test('RLS cleanup drops only policies covered by an existing FOR ALL policy', () => {
  const expected = [
    'notification_preferences_insert', 'notification_preferences_read', 'notification_preferences_update',
    'push_subscriptions_delete', 'push_subscriptions_insert', 'push_subscriptions_read', 'push_subscriptions_update',
    'wallpaper_update', 'wallpaper_delete', 'wallpaper_insert', 'wallpaper_read',
    'rim_ad_targets_admin_all', 'channel_invites_read_manager',
    'channel_wallpapers_delete', 'channel_wallpapers_insert', 'channel_wallpapers_update',
    'messenger_statistics_admin_read', 'user_achievements_award_admin', 'user_achievements_read'
  ];
  for (const policy of expected) {
    assert.match(sql, new RegExp('drop policy if exists ' + policy + '\\b', 'i'), policy);
  }
});

test('restrictive seed-only session gates are never dropped', () => {
  assert.doesNotMatch(sql, /drop policy[^;]*rim_seed_only_session_gate/i);
});

test('distinct visibility and ad-management policies are retained', () => {
  for (const retained of ['ad_targets_read', 'ad_targets_admin_insert', 'ad_targets_admin_update', 'ad_targets_admin_delete', 'channel_wallpapers_read_visible']) {
    assert.doesNotMatch(sql, new RegExp('drop policy if exists ' + retained + '\\b', 'i'), retained);
  }
});
