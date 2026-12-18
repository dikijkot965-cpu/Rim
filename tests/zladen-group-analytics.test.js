import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261218085334_rim_zladen_group_analytics_rpc.sql', import.meta.url), 'utf8');
const controller = readFileSync(new URL('../src/application/zladen-group-console-controller.js', import.meta.url), 'utf8');

test('group analytics RPC is security-definer but authorizes only group owners and admins', () => {
  assert.match(migration, /security definer/);
  assert.match(migration, /auth\.uid\(\)/);
  assert.match(migration, /v_creator is distinct from v_actor/);
  assert.match(migration, /coalesce\(v_role,''\) not in \('owner','admin'\)/);
  assert.match(migration, /v_e2e in \('required','pending'\)/);
  assert.match(migration, /revoke all on function public\.rim_zladen_get_group_analytics\(uuid\) from public,anon/);
  assert.match(migration, /grant execute on function public\.rim_zladen_get_group_analytics\(uuid\) to authenticated/);
});

test('analytics returns aggregate counts, top members and recent moderation actions', () => {
  for (const key of ['member_count','message_count','active_members_7d','active_warnings','active_mutes','active_bans','moderation_actions','top_members','recent_actions']) {
    assert.match(migration, new RegExp("'" + key + "'"));
  }
});

test('group console loads analytics asynchronously and safely renders server data', () => {
  assert.match(controller, /data-zc-analytics/);
  assert.match(controller, /client\.rpc\('rim_zladen_get_group_analytics'/);
  assert.match(controller, /escapeHtml\(row\.display_name/);
  assert.match(controller, /analytics_failed/);
  assert.match(controller, /Активные участники/);
  assert.match(controller, /Последние действия/);
});
