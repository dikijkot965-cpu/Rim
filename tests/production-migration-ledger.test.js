import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const readJson = path => readFile(new URL(path, import.meta.url), 'utf8').then(JSON.parse);

test('production migration ledger separates applied sources from explicitly pending local migrations', async () => {
  const [ledger, moduleMap, entries, currentStatus] = await Promise.all([
    readJson('../supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json'),
    readJson('../RIM_MODULE_MAP.json'),
    readdir(new URL('../supabase/migrations/', import.meta.url)),
    readFile(new URL('../docs/CURRENT_STATUS.md', import.meta.url), 'utf8')
  ]);

  const sourceVersions = entries.filter(name => /^\d{14}_.+\.sql$/.test(name)).map(name => name.slice(0, 14)).sort();
  const appliedVersions = ledger.migrations.map(item => item.version).sort();
  const pending = ledger.pending_local_migrations || [];
  const pendingVersions = pending.map(item => item.version).sort();
  const unregisteredVersions = sourceVersions.filter(version => !appliedVersions.includes(version));

  assert.equal(new Set(sourceVersions).size, sourceVersions.length, 'migration source versions must be unique');
  assert.equal(new Set(appliedVersions).size, appliedVersions.length, 'applied migration versions must be unique');
  assert.equal(ledger.production_applied_migration_count, appliedVersions.length);
  assert.equal(ledger.repository_migration_file_count, sourceVersions.length);
  assert.equal(ledger.exact_version_matches, appliedVersions.filter(version => sourceVersions.includes(version)).length);
  assert.equal(ledger.applied_migrations_missing_local_source, 0);
  assert.deepEqual(unregisteredVersions, pendingVersions);
  assert.deepEqual((ledger.unregistered_local_versions || []).slice().sort(), pendingVersions);
  assert.deepEqual((ledger.unregistered_local_migration_versions || []).slice().sort(), pendingVersions);
  assert.equal(ledger.pending_local_migration_count, pendingVersions.length);
  assert.deepEqual([...appliedVersions, ...pendingVersions].sort(), sourceVersions);

  for (const migration of ledger.migrations) {
    assert.equal(migration.source_status, 'present');
    await readFile(new URL('../' + migration.source_path, import.meta.url), 'utf8');
  }
  for (const migration of pending) {
    assert.equal(migration.source_status, 'pending');
    assert.ok(migration.reason);
    await readFile(new URL('../' + migration.source_path, import.meta.url), 'utf8');
  }

  const moduleLedger = moduleMap.verification.production_migration_ledger;
  assert.equal(moduleLedger.applied, ledger.production_applied_migration_count);
  assert.equal(moduleLedger.repository_sources, ledger.repository_migration_file_count);
  assert.equal(moduleLedger.exact_matches, ledger.exact_version_matches);
  assert.equal(moduleLedger.missing_sources, 0);
  assert.equal(moduleLedger.unregistered_local_versions, pendingVersions.length);
  assert.equal(moduleLedger.pending_local_versions, pendingVersions.length);
  assert.equal(moduleLedger.db_push_allowed, false);
  assert.deepEqual(moduleMap.production_migration_ledger, moduleLedger);
  assert.equal(moduleLedger.latest_version, ledger.migrations.map(item => item.version).sort().at(-1));
  for (const migration of pending) {
    assert.ok(moduleMap.layers.database.includes(migration.source_path), `pending migration must be visible in the architecture map: ${migration.version}`);
  }

  const statusLine = currentStatus.match(/^- Production migration ledger: (\d+) applied production migrations; (\d+) local SQL sources; (\d+) exact version matches(?:; \d+ pending migrations?)?; db push (blocked|allowed)\.$/m);
  assert.ok(statusLine, 'current status must contain the canonical migration ledger line');
  assert.deepEqual(statusLine.slice(1, 5), [
    String(ledger.production_applied_migration_count),
    String(ledger.repository_migration_file_count),
    String(ledger.exact_version_matches),
    ledger.db_push_allowed ? 'allowed' : 'blocked'
  ]);
});
