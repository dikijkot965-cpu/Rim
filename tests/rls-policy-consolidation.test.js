import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261209100558_rim_rls_policy_consolidation_non_e2e.sql', import.meta.url), 'utf8');

test('non-E2E policy consolidation replaces every reviewed duplicate visibility group', () => {
  const dropped = [
    'app_channels_read', 'channel_catalog_read',
    '"Members can view conversations"', '"Public groups are discoverable"', 'conversations_group_creator_read',
    'conversation_read_state_read', 'direct_chat_members_can_view_peer_read_state',
    'music_tracks_read_public_or_owner', 'music_tracks_shared_read',
    'storage_usage_admin_read', 'storage_usage_read_own'
  ];
  for (const name of dropped) assert.ok(sql.toLowerCase().includes('drop policy if exists ' + name.toLowerCase()), name);
  for (const name of [
    'channels_read_access','conversations_read_access','conversation_read_state_read_access',
    'music_tracks_read_access','user_storage_usage_read_access'
  ]) assert.match(sql, new RegExp('create policy ' + name + '\\b','i'));
});

test('former FOR ALL write policies become explicit insert, update and delete policies', () => {
  const groups = [
    ['achievements_admin_insert','achievements_admin_update','achievements_admin_delete'],
    ['user_achievements_admin_insert','user_achievements_admin_update','user_achievements_admin_delete'],
    ['channel_wallpapers_insert','channel_wallpapers_update','channel_wallpapers_delete'],
    ['playlists_owner_insert','playlists_owner_update','playlists_owner_delete'],
    ['playlist_items_owner_insert','playlist_items_owner_update','playlist_items_owner_delete'],
    ['profile_private_details_insert','profile_private_details_update','profile_private_details_delete'],
    ['profile_privacy_owner_insert','profile_privacy_owner_update','profile_privacy_owner_delete'],
    ['moderation_actions_admin_insert','moderation_actions_admin_update','moderation_actions_admin_delete']
  ];
  for (const group of groups) for (const name of group) {
    assert.match(sql, new RegExp('create policy ' + name + '[\\s\\S]*?for (?:insert|update|delete)', 'i'), name);
  }
  assert.doesNotMatch(sql, /create policy[\\s\\S]*?for all/i);
});

test('visibility unions retain the old owner, membership, public, catalog and admin branches', () => {
  for (const token of [
    'is_public = true','owner_id = (select auth.uid())','catalog_visible = true',
    'public.app_is_channel_member(id)','public.app_is_imperator()','public.app_can_view_channel(id)',
    'public.is_conversation_member(id)','is_private = false','created_by = (select auth.uid())',
    'public.can_access_music_track(id)','user_id = (select auth.uid())'
  ]) assert.ok(sql.toLowerCase().includes(token.toLowerCase()), token);
});

test('E2E and restrictive seed-only session policies are outside this migration', () => {
  assert.doesNotMatch(sql, /rim_e2e|e2e_/i);
  assert.doesNotMatch(sql, /rim_seed_only_session_gate/i);
});
