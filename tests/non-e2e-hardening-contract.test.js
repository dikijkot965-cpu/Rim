import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('non-E2E SECURITY DEFINER hardening only changes safe search_path settings', () => {
  const sql = read('supabase/migrations/20261210135537_rim_non_e2e_definer_search_path_hardening.sql');
  assert.match(sql, /has_function_privilege\('authenticated'/);
  assert.match(sql, /search_path=public/);
  assert.match(sql, /SET search_path = pg_catalog, public, pg_temp/);
  assert.match(sql, /e2e\|bank\|finance\|rin\|exchange\|currency\|mcp/);
  assert.doesNotMatch(sql, /REVOKE|DROP FUNCTION|CREATE OR REPLACE FUNCTION/i);
});

test('foreign-key coverage migration is additive and excludes protected domains', () => {
  const sql = read('supabase/migrations/20261210135542_rim_non_e2e_fk_index_coverage.sql');
  assert.match(sql, /contype = 'f'/);
  assert.match(sql, /indisvalid/);
  assert.match(sql, /indisready/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS/);
  assert.match(sql, /e2e\|bank\|finance\|rin\|exchange\|currency\|mcp\|ledger\|wallet/);
  assert.doesNotMatch(sql, /DROP INDEX|DROP TABLE|DELETE FROM|TRUNCATE/i);
});

test('production SECURITY DEFINER inventory reports identity and search-path review gaps', () => {
  const sql = read('supabase/diagnostics/rim_production_security_function_inventory.sql');
  assert.match(sql, /auth_without_uid_review/);
  assert.match(sql, /missing_search_path/);
  assert.match(sql, /total_authenticated_executable_security_definers/);
  assert.match(sql, /has_function_privilege\('authenticated'/);
  assert.doesNotMatch(sql, /\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|GRANT|REVOKE)\b/i);
});

test('capacity audit SQL is read-only', () => {
  const sql = read('supabase/diagnostics/rim_capacity_reliability_audit.sql');
  assert.match(sql, /pg_stat_activity/);
  assert.match(sql, /pg_stat_statements/);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /search_path_pinned/);
  assert.match(sql, /references_auth_uid/);
  assert.match(sql, /contains_dynamic_execute/);
  assert.ok(sql.includes("~* '\\mEXECUTE\\M'"));
  assert.match(sql, /review_scope/);
  assert.doesNotMatch(sql, /\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE|GRANT|REVOKE)\b/i);
});

test('Android emulator smoke checks the actual Android DOM and browser capabilities', () => {
  const script = read('scripts/android-emulator-smoke.mjs');
  const workflow = read('.github/workflows/rim-android-emulator-smoke.yml');
  assert.match(script, /Runtime\.evaluate/);
  assert.match(script, /Android/i);
  assert.match(script, /horizontalOverflow/);
  assert.match(script, /serviceWorker/);
  assert.match(script, /indexedDB/);
  assert.match(script, /webCrypto/);
  assert.match(workflow, /ReactiveCircus\/android-emulator-runner@[a-f0-9]{40}/);
  assert.match(workflow, /workflow_dispatch/);
});

test('capacity workflow is staging-only and uses bounded, read-only suites', () => {
  const workflow = read('.github/workflows/rim-staging-capacity-test.yml');
  const realtime = read('tests/load/rim-realtime-load.js');
  const rest = read('tests/load/rim-rest-load.js');
  assert.match(workflow, /environment: rim-load-test/);
  assert.match(workflow, /RIM_LOAD_TEST_ALLOW_STAGING: YES/);
  assert.match(workflow, /10000/);
  assert.match(realtime, /phx_join/);
  assert.match(rest, /select=id&limit=1/);
  assert.doesNotMatch(rest + realtime, /\.insert\(|\.update\(|\.delete\(/);
});
