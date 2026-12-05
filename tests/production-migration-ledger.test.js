import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const readJson = path => readFile(new URL(path, import.meta.url), 'utf8').then(JSON.parse);

test('production migration ledger matches every executable SQL migration source', async () => {
  const [ledger, moduleMap, entries] = await Promise.all([
    readJson('../supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json'),
    readJson('../RIM_MODULE_MAP.json'),
    readdir(new URL('../supabase/migrations/', import.meta.url))
  ]);

  const sourceVersions = entries
    .filter(name => /^\d{14}_.+\.sql$/.test(name))
    .map(name => name.slice(0, 14))
    .sort();
  const appliedVersions = ledger.migrations.map(item => item.version).sort();

  assert.equal(new Set(sourceVersions).size, sourceVersions.length, 'migration source versions must be unique');
  assert.equal(new Set(appliedVersions).size, appliedVersions.length, 'applied migration versions must be unique');
  assert.equal(ledger.production_applied_migration_count, appliedVersions.length);
  assert.equal(ledger.repository_migration_file_count, sourceVersions.length);
  assert.equal(ledger.exact_version_matches, sourceVersions.length);
  assert.equal(ledger.applied_migrations_missing_local_source, 0);
  assert.deepEqual(appliedVersions, sourceVersions);

  for (const migration of ledger.migrations) {
    assert.equal(migration.source_status, 'present');
    await readFile(new URL('../' + migration.source_path, import.meta.url), 'utf8');
  }

  assert.equal(moduleMap.production_migration_ledger.applied, ledger.production_applied_migration_count);
  assert.equal(moduleMap.production_migration_ledger.repository_sources, ledger.repository_migration_file_count);
  assert.equal(moduleMap.production_migration_ledger.exact_matches, ledger.exact_version_matches);
  assert.equal(moduleMap.production_migration_ledger.missing_sources, 0);
  assert.equal(moduleMap.production_migration_ledger.db_push_allowed, false);
});
