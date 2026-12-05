import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/archive/unapplied/20261205103000_rim_iteration_210_spam_event_rpc_limits.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('spam-event RPC derives identity from the JWT and pins its search path', () => {
  assert.match(compact, /create or replace function public\.app_record_spam_event\(/);
  assert.match(compact, /security definer set search_path = ''/);
  assert.match(compact, /v_actor uuid := auth\.uid\(\)/);
  assert.match(compact, /values \(v_actor, pg_catalog\.btrim\(p_event_type\), v_metadata\)/);
  assert.doesNotMatch(compact, /p_user_id|execute\s+/);
});

test('spam-event metadata and event type have explicit size bounds', () => {
  assert.match(compact, /pg_catalog\.length\(pg_catalog\.btrim\(p_event_type\)\) not between 1 and 80/);
  assert.match(compact, /pg_catalog\.pg_column_size\(v_metadata\) > 4096/);
});

test('spam-event rate limit is serialized per actor and uses the existing time index', () => {
  assert.match(compact, /pg_catalog\.pg_advisory_xact_lock/);
  assert.match(compact, /pg_catalog\.hashtextextended\(v_actor::text, 0\)/);
  assert.match(compact, /where e\.user_id = v_actor and e\.created_at > pg_catalog\.statement_timestamp\(\) - interval '1 minute'/);
  assert.match(compact, /if v_recent >= 60 then/);
});

test('spam-event hardening remains staged and contains no grants or data mutation outside the RPC', () => {
  assert.match(sql, /status:\s*unapplied/i);
  assert.doesNotMatch(compact, /^grant\s+/m);
  assert.doesNotMatch(compact, /delete from public\.spam_events|truncate public\.spam_events/);
  assert.ok(migrationPath.startsWith('supabase/archive/unapplied/'));
  assert.ok(!migrationPath.startsWith('supabase/migrations/'));
});
