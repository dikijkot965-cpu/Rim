import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationPath = 'supabase/migrations/20261205055739_rim_iteration_212_anon_grant_revoke.sql';
const sql = fs.readFileSync(path.join(root, migrationPath), 'utf8');
const compact = sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').toLowerCase();

test('production migration revokes existing anonymous table and sequence privileges', () => {
  assert.match(compact, /revoke all privileges on all tables in schema public from anon/);
  assert.match(compact, /revoke all privileges on all sequences in schema public from anon/);
});

test('migration leaves authenticated and service-role grants untouched', () => {
  assert.doesNotMatch(compact, /from authenticated|from service_role/);
  assert.doesNotMatch(compact, /alter default privileges/);
});

test('migration is narrowly scoped and preserves schema/data', () => {
  assert.doesNotMatch(compact, /drop table|truncate|delete from|update public\./);
  assert.match(sql, /188 public tables have RLS enabled/i);
  assert.ok(migrationPath.startsWith('supabase/migrations/'));
});
