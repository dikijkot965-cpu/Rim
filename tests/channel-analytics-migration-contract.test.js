import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/migrations/20261227183000_rim_channel_daily_analytics_v1.sql', import.meta.url), 'utf8');
const repository = fs.readFileSync(new URL('../src/infrastructure/supabase/channel-profile-details.ts', import.meta.url), 'utf8');
const controller = fs.readFileSync(new URL('../src/application/channel-feed-controller.js', import.meta.url), 'utf8');

test('channel daily analytics use a durable aggregate table and trusted insert triggers', () => {
  assert.match(migration, /create table if not exists public\\.channel_daily_stats/);
  assert.match(migration, /primary key \\(channel_id, stat_date\\)/);
  for (const table of ['channel_views', 'channel_members', 'channel_posts', 'channel_reactions']) {
    assert.match(migration, new RegExp('after insert on public\\\\.' + table));
  }
  for (const metric of ['views', 'subscribers', 'posts', 'reactions']) {
    assert.match(migration, new RegExp("when '" + metric + "'"));
  }
});

test('analytics rows are manager-readable only and view inserts are self-attributed', () => {
  assert.match(migration, /create policy channel_daily_stats_manager_read[\\s\\S]*app_can_manage_channel\\(channel_id\\)/);
  assert.match(migration, /revoke all on public\\.channel_daily_stats from public, anon, authenticated/);
  assert.match(migration, /grant select on public\\.channel_daily_stats to authenticated/);
  assert.match(migration, /revoke all on public\\.channel_views from public, anon, authenticated/);
  assert.match(migration, /user_id = \\(select auth\\.uid\\(\\)\\)/);
});

test('analytics failures remain visible instead of becoming plausible zero metrics', () => {
  assert.match(repository, /if \\(daily\\.error\\) return Err\\(daily\\.error\\)/);
  assert.match(controller, /analyticsError/);
  assert.match(controller, /Статистика временно недоступна/);
});
