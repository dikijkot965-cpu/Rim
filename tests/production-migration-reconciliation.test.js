import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('production migration ledger and repository sources agree on the latest applied migrations', () => {
  const ledger = JSON.parse(readFileSync(join(root, 'supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json'), 'utf8'));
  const moduleMap = JSON.parse(readFileSync(join(root, 'RIM_MODULE_MAP.json'), 'utf8'));
  const expected = [
    ['20261219143743', 'rim_exact_theme_preference_v1', 'supabase/migrations/20261219143743_rim_exact_theme_preference_v1.sql'],
    ['20261219143747', 'rim_admin_notification_campaigns_v1', 'supabase/migrations/20261219143747_rim_admin_notification_campaigns_v1.sql'],
    ['20261219191823', 'rim_security_audit_lab_and_e2e_lab_events', 'supabase/migrations/20261219191823_rim_security_audit_lab_and_e2e_lab_events.sql'],
    ['20261220053400', 'rim_channel_comment_replies', 'supabase/migrations/20261220053400_rim_channel_comment_replies.sql']
  ];

  const pending = ledger.pending_local_migrations || [];
  assert.equal(ledger.production_applied_migration_count, ledger.migrations.length);
  assert.equal(ledger.repository_migration_file_count, ledger.production_applied_migration_count + pending.length);
  assert.equal(ledger.exact_version_matches, ledger.production_applied_migration_count);
  assert.equal(ledger.pending_local_migration_count, pending.length);
  assert.deepEqual((ledger.unregistered_local_versions || []).slice().sort(), pending.map(item => item.version).sort());
  for (const item of pending) {
    assert.equal(item.source_status, 'pending');
    assert.equal(existsSync(join(root, item.source_path)), true);
    assert.ok(moduleMap.layers.database.includes(item.source_path));
  }
  assert.equal(ledger.applied_migrations_missing_local_source, 0);
  assert.equal(ledger.db_push_allowed, false);
  for (const version of ['20261220003600', '20261220120000', '20261220130000']) {
    const pending = ledger.pending_local_migrations.find(item => item.version === version);
    assert.equal(pending?.source_status, 'pending');
    assert.equal(existsSync(join(root, pending.source_path)), true);
  }

  for (const [version, name, sourcePath] of expected) {
    const entry = ledger.migrations.find(item => item.version === version);
    assert.equal(entry?.name, name);
    assert.equal(entry?.source_path, sourcePath);
    assert.equal(entry?.source_status, 'present');
    assert.equal(existsSync(join(root, sourcePath)), true);
    assert.ok(moduleMap.layers.database.includes(sourcePath));
  }
});
