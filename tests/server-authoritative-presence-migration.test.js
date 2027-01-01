import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20270101110000_rim_server_authoritative_presence.sql'),
  'utf8'
);

test('clients cannot choose their own last_seen_at timestamp', () => {
  assert.match(migration, /revoke update\\s*\\(last_seen_at\\)[\\s\\S]*from public, anon, authenticated/i);
  assert.match(migration, /create or replace function public\\.rim_touch_own_presence\\(\\)/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = ''/i);
  assert.match(migration, /v_actor uuid := auth\\.uid\\(\\)/i);
  assert.match(migration, /set last_seen_at = statement_timestamp\\(\\)/i);
  assert.match(migration, /where id = v_actor\\s+and show_online is true/i);
  assert.match(migration, /revoke all on function public\\.rim_touch_own_presence\\(\\)[\\s\\S]*from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\\.rim_touch_own_presence\\(\\)\\s+to authenticated/i);
});

test('heartbeat RPC accepts no client identity or timestamp parameters', () => {
  assert.match(migration, /function public\\.rim_touch_own_presence\\(\\)\\s+returns timestamptz/i);
  assert.doesNotMatch(migration, /p_user_id|p_last_seen_at|current_setting\\('request\\.jwt\\.claim\\.sub'/i);
});
