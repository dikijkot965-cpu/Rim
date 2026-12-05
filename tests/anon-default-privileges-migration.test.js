import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/archive/unapplied/20261205093000_rim_iteration_209_anon_default_privilege_hardening.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');

test('staged privilege migration removes current anonymous table and sequence grants', () => {
  assert.match(sql, /revoke all privileges on all tables in schema public from anon/i);
  assert.match(sql, /revoke all privileges on all sequences in schema public from anon/i);
});

test('both public object owners stop granting client privileges by default', () => {
  assert.match(sql, /alter default privileges for role postgres in schema public\s+revoke all on tables from anon/i);
  assert.match(sql, /alter default privileges for role postgres in schema public\s+revoke all on sequences from anon/i);
  assert.match(sql, /alter default privileges for role postgres in schema public\s+revoke execute on functions from anon, authenticated, service_role/i);
  assert.match(sql, /alter default privileges for role supabase_admin in schema public\s+revoke all on tables from anon/i);
  assert.match(sql, /alter default privileges for role supabase_admin in schema public\s+revoke all on sequences from anon/i);
  assert.match(sql, /alter default privileges for role supabase_admin in schema public\s+revoke execute on functions from anon, authenticated, service_role/i);
});

test('migration does not introduce grants or revoke existing authenticated table access', () => {
  assert.doesNotMatch(sql, /^\s*grant\s+/im);
  assert.doesNotMatch(sql, /revoke all privileges on all (tables|sequences) in schema public from (authenticated|service_role)/i);
});

test('migration is explicitly staged and excluded from the production migration ledger', () => {
  assert.match(sql, /status:\s*unapplied/i);
  assert.match(sql, /do not move into supabase\/migrations/i);
  assert.ok(migrationPath.startsWith('supabase/archive/unapplied/'));
  assert.ok(!migrationPath.startsWith('supabase/migrations/'));
});
