import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

const migration = await read('supabase/migrations/20261217200146_rim_e2e_legacy_device_directory_dml_revoke.sql');
const normalized = migration.replace(/--.*$/gm, '').replaceAll('\n', ' ').toLowerCase();

test('legacy E2E device directory tables are read-only to API roles', () => {
  for (const table of [
    'rim_e2e_devices',
    'rim_e2e_signed_prekeys',
    'rim_e2e_one_time_prekeys',
    'rim_e2e_key_change_events'
  ]) assert.ok(normalized.includes(`public.${table}`), `missing privilege revocation for ${table}`);
  assert.match(normalized, /revoke insert, update, delete/);
  assert.match(normalized, /from public, anon, authenticated/);
  assert.doesNotMatch(normalized, /revoke select/);
});

test('legacy direct-write repository is not wired into the production application', async () => {
  const app = await read('src/app.js');
  const runtime = await read('src/security/e2e/supabase-signal-relay.js');
  const edge = await read('supabase/functions/rim-e2e-relay/index.ts');
  assert.doesNotMatch(app, /E2EDeviceRepository|e2e-device-repository/);
  assert.match(runtime, /functions\.invoke\('rim-e2e-relay'/);
  assert.match(edge, /auth\.getUser\(jwt\)/);
  assert.match(edge, /rim_e2e_relay_register_device/);
});

test('SQL integration fixture verifies client DML revocation and preserves service-role access', async () => {
  const sql = await read('tests/sql/e2e-legacy-directory-privileges.integration.sql');
  assert.match(sql, /20261217200146_rim_e2e_legacy_device_directory_dml_revoke\.sql/);
  assert.match(sql, /authenticated.*SELECT/i);
  assert.match(sql, /authenticated.*INSERT/i);
  assert.match(sql, /service_role.*INSERT/i);
  assert.match(sql, /rim_e2e_key_change_events/);
});
