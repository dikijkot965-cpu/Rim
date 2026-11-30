import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261130052235_rim_iteration_192_user_report_self_target_guard.sql'),
  'utf8'
);

test('user reports no longer has the legacy permissive INSERT-policy bypass', () => {
  assert.match(migration, /drop policy if exists reports_create_own on public\.user_reports/i);
  assert.doesNotMatch(migration, /drop policy if exists user_reports_insert_own on public\.user_reports/i);
});
