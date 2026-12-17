import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(
  new URL('../supabase/migrations/20261217122905_rim_e2e_diagnostics_read_policy_consolidation.sql', import.meta.url),
  'utf8'
);
const normalized = migration.replace(/--.*$/gm, '').replace(/\s+/g, ' ').toLowerCase();

test('E2E diagnostics read policy consolidation removes both prior permissive policies', () => {
  assert.match(normalized, /drop policy if exists rim_e2e_diagnostics_read_self on public\.rim_e2e_diagnostics/);
  assert.match(normalized, /drop policy if exists rim_e2e_diagnostics_read_superadmin on public\.rim_e2e_diagnostics/);
  assert.match(normalized, /create policy rim_e2e_diagnostics_read_access/);
});

test('consolidated policy preserves self-read and superadmin visibility for authenticated users', () => {
  assert.match(normalized, /for select to authenticated using/);
  assert.match(normalized, /user_id = \(select auth\.uid\(\)\)/);
  assert.match(normalized, /r\.user_id = \(select auth\.uid\(\)\)/);
  assert.match(normalized, /r\.role = 'superadmin'/);
  assert.match(normalized, / or exists \(/);
});

test('migration is narrowly scoped to policy consolidation', () => {
  assert.doesNotMatch(normalized, /alter table|drop table|truncate|delete from|update public\./);
});

test('PostgreSQL integration fixture exercises self and superadmin visibility', async () => {
  const sql = await readFile(new URL('../tests/sql/e2e-diagnostics-policy-consolidation.integration.sql', import.meta.url), 'utf8');
  assert.match(sql, /rim_e2e_diagnostics_read_policy_consolidation\.sql/);
  assert.match(sql, /self-read policy exposed rows outside the current user/);
  assert.match(sql, /superadmin policy did not preserve global diagnostics visibility/);
});
