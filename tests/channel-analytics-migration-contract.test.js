import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/migrations/20261227183000_rim_channel_daily_analytics_v1.sql', import.meta.url), 'utf8');
const repository = fs.readFileSync(new URL('../src/infrastructure/supabase/channel-profile-details.ts', import.meta.url), 'utf8');
const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');

test('channel daily analytics use a durable aggregate table and trusted insert triggers', () => {
  assert.ok(migration.includes('create table if not exists public.channel_daily_stats'));
  assert.ok(migration.includes('primary key (channel_id, stat_date)'));
  assert.ok(migration.includes('channel_views_unique_user_day_idx'));
  assert.ok(!migration.includes('from public.channel_reactions r'), 'pre-migration reaction rows must not be assigned a false event date');
  for (const table of ['channel_views', 'channel_members', 'channel_posts', 'channel_reactions']) {
    assert.ok(migration.includes('after insert on public.' + table));
  }
  for (const metric of ['views', 'subscribers', 'posts', 'reactions']) {
    assert.ok(migration.includes("when '" + metric + "'"));
  }
});

test('analytics rows are manager-readable only and view inserts are self-attributed', () => {
  assert.ok(migration.includes('create policy channel_daily_stats_manager_read'));
  assert.ok(migration.includes('app_can_manage_channel(channel_id)'));
  assert.ok(migration.includes('revoke all on public.channel_daily_stats from public, anon, authenticated'));
  assert.ok(migration.includes('grant select on public.channel_daily_stats to authenticated'));
  assert.ok(migration.includes('revoke all on public.channel_views from public, anon, authenticated'));
  assert.ok(migration.includes('grant select (channel_id, user_id, view_date) on public.channel_views to authenticated'));
  assert.ok(migration.includes('user_id = (select auth.uid())'));
});

test('analytics failures remain visible instead of becoming plausible zero metrics', () => {
  assert.ok(repository.includes('if (daily.error) return Err(daily.error)'));
  assert.ok(controller.includes('analyticsError'));
  assert.ok(controller.includes('Статистика временно недоступна'));
});
