import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/migrations/20261205055458_rim_iteration_211_production_rpc_hardening.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const analyticsSql = sql.slice(sql.indexOf('create or replace function public.rim_admin_analytics_timeseries'));
const compact = analyticsSql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('analytics RPC preserves its contract and superadmin authorization', () => {
  assert.match(compact, /function public\.rim_admin_analytics_timeseries\(p_days integer default 14\)/);
  assert.match(compact, /returns table\( day date, registrations bigint, active_users bigint, messages bigint, comments bigint, channel_views bigint, ad_impressions bigint, ad_clicks bigint, poll_votes bigint \)/);
  assert.match(compact, /security definer set search_path = ''/);
  assert.match(compact, /r\.user_id = auth\.uid\(\) and r\.role = 'superadmin'/);
});

test('analytics date range remains bounded to 1..90 days', () => {
  assert.match(compact, /v_days integer := greatest\(1, least\(coalesce\(p_days, 14\), 90\)\)/);
  assert.match(compact, /v_start date := current_date - v_days \+ 1/);
  assert.match(compact, /v_end date := current_date \+ 1/);
});

test('analytics uses one grouped source scan per metric table', () => {
  for (const table of ['auth.users', 'public.app_analytics_events', 'public.chat_messages', 'public.channel_post_comments', 'public.ad_events', 'public.channel_poll_votes']) {
    assert.equal(compact.split('from ' + table).length - 1, 1, table + ' should be scanned once');
  }
  assert.match(compact, /count\(distinct e\.user_id\) as active_user_count/);
  assert.match(compact, /count\(\*\) filter \(where e\.event_type = 'channel_view'\)/);
  assert.match(compact, /count\(\*\) filter \(where a\.event_type = 'impression'\)/);
  assert.match(compact, /count\(\*\) filter \(where a\.event_type = 'click'\)/);
  assert.match(compact, /left join activity a on a\.day_key = d\.day_key/);
});

test('analytics uses sargable time bounds instead of per-day date casts in filters', () => {
  assert.equal((compact.match(/created_at >= v_start::timestamptz/g) || []).length, 6);
  assert.equal((compact.match(/created_at < v_end::timestamptz/g) || []).length, 6);
  assert.doesNotMatch(compact, /created_at::date = days\.d/);
  assert.doesNotMatch(compact, /execute\s+/);
});

test('analytics replacement is deployed and does not mutate source tables', () => {
  assert.match(sql, /RIM Iteration 211 — production RPC hardening/i);
  assert.doesNotMatch(compact, /insert into|update public\.|delete from|truncate/);
  assert.ok(migrationPath.startsWith('supabase/migrations/'));
});
