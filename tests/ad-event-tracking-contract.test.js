import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const legacyAd = await readFile(new URL('../assets/js/legacy/06-legacy-06.js', import.meta.url), 'utf8');
const restoredAd = await readFile(new URL('../assets/js/legacy/12-rim-restore-layer-2026-11.js', import.meta.url), 'utf8');
const schema = await readFile(new URL('../supabase/migrations/20261101124400_create_imperial_ad_campaign_system.sql', import.meta.url), 'utf8');

test('legacy ad impressions and clicks use the deployed owner-scoped ad_events table', () => {
  assert.doesNotMatch(legacyAd, /rim_record_ad_event/);
  assert.doesNotMatch(restoredAd, /rim_record_ad_event/);
  assert.match(legacyAd, /from\('ad_events'\)\.insert\(\{campaign_id:ad\.id,user_id:currentUser\.id,event_type:'impression',channel_id:channelId\}\)/);
  assert.match(legacyAd, /from\('ad_events'\)\.insert\(\{campaign_id:id,user_id:currentUser\.id,event_type:'click'/);
  assert.match(restoredAd, /from\('ad_events'\)\.insert\(\{campaign_id:ad\.id,user_id:currentUser\.id,event_type:'impression',channel_id:channelId\}\)/);
});

test('ad_events RLS only permits an authenticated owner to record an event for an active campaign', () => {
  assert.match(schema, /alter table public\.ad_events enable row level security/i);
  assert.match(schema, /create policy ad_events_owner_insert on public\.ad_events/i);
  assert.match(schema, /with check\s*\(\s*user_id\s*=\s*auth\.uid\(\)/i);
  assert.match(schema, /c\.status\s*=\s*'active'/i);
});
