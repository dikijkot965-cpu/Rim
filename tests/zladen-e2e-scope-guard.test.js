import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(new URL('../supabase/migrations/20261218153228_rim_zladen_e2e_scope_hardening.sql', import.meta.url), 'utf8');
const helpGuard = fs.readFileSync(new URL('../supabase/migrations/20261128054228_rim_iteration_183_zladen_help_secret_scope_guard.sql', import.meta.url), 'utf8');
const controller = fs.readFileSync(new URL('../src/application/zladen-group-console-controller.js', import.meta.url), 'utf8');
const installScopedStatsFix = fs.readFileSync(new URL('../supabase/migrations/20261218154535_rim_zladen_member_stats_install_scope.sql', import.meta.url), 'utf8');

const dispatchers = [
  'rim_zladen_before_message_controls',
  'rim_zladen_filter_commands',
  'rim_zladen_filter_content',
  'rim_zladen_group_bot_arrival',
  'rim_zladen_group_welcome',
  'rim_zladen_handle_clan_commands',
  'rim_zladen_handle_command_controls',
  'rim_zladen_handle_extended_message',
  'rim_zladen_handle_games_economy_triggers',
  'rim_zladen_handle_member_join_triggers',
  'rim_zladen_handle_menu_message',
  'rim_zladen_handle_message',
  'rim_zladen_handle_social_games',
  'rim_zladen_track_member_message'
];

test('every Zlydia content and membership dispatcher uses the shared privacy guard', () => {
  for (const name of dispatchers) {
    const start = migration.indexOf(`CREATE OR REPLACE FUNCTION private.${name}(`);
    assert.notEqual(start, -1, `missing replacement for ${name}`);
    const next = migration.indexOf('CREATE OR REPLACE FUNCTION private.', start + 1);
    const block = migration.slice(start, next === -1 ? migration.length : next);
    assert.match(block, /private\.rim_zladen_scope_is_excluded\(/, `${name} must use the shared E2E/secret guard`);
  }
});

test('all replacement PL/pgSQL functions have complete body and statement terminators', () => {
  assert.doesNotMatch(migration, /^end \$function\$$/m);
  assert.doesNotMatch(migration, /^\$function\$$/m);
  assert.match(migration, /end; \$function\$;/);
});

test('the shared guard excludes pending E2E, required E2E and secret conversations', () => {
  assert.match(migration, /coalesce\(p_e2e_mode, 'off'\) IN \('pending', 'required'\)/);
  assert.match(migration, /OR coalesce\(p_is_secret, false\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION private\.rim_zladen_scope_is_excluded\(text, boolean\) FROM public, anon, authenticated/);
});

test('the existing detailed-help dispatcher retains its secret and pending-scope guard', () => {
  assert.match(helpGuard, /v_is_secret is true/);
  assert.match(helpGuard, /coalesce\(v_e2e_mode, 'off'\) in \('pending', 'required'\)/);
});

test('the RIM group console refuses commands in pending, required and secret scopes', () => {
  assert.match(controller, /\['required', 'pending'\]\.includes\(group\.data\.e2e_mode\)/);
  assert.match(controller, /group\.data\.is_secret === true/);
});


test('Zlydia analytics refuses secret and E2E scopes before reading group statistics', () => {
  const start = migration.indexOf('CREATE OR REPLACE FUNCTION public.rim_zladen_get_group_analytics(');
  assert.notEqual(start, -1);
  const block = migration.slice(start);
  assert.match(block, /select type,created_by,e2e_mode,is_secret/);
  assert.match(block, /private\.rim_zladen_scope_is_excluded\(v_e2e, v_is_secret\)/);
});

test('Zlydia scope hardening is reconciled with the production migration ledger and architecture map', () => {
  const ledger = JSON.parse(fs.readFileSync(new URL('../supabase/PRODUCTION_MIGRATION_LEDGER_2026-11-30.json', import.meta.url), 'utf8'));
  const moduleMap = JSON.parse(fs.readFileSync(new URL('../RIM_MODULE_MAP.json', import.meta.url), 'utf8'));
  const migrationVersion = '20261218153228';
  const migrationName = '20261218153228_rim_zladen_e2e_scope_hardening.sql';
  const entry = ledger.migrations.find(item => item.version === migrationVersion);
  const statsMigrationVersion = '20261218154535';
  const statsMigrationName = '20261218154535_rim_zladen_member_stats_install_scope.sql';
  const statsEntry = ledger.migrations.find(item => item.version === statsMigrationVersion);

  assert.ok(entry, 'the production ledger must include the Zlydia privacy migration');
  assert.equal(entry.source_status, 'present');
  assert.equal(entry.source_path, `supabase/migrations/${migrationName}`);
  assert.equal(ledger.production_applied_migration_count, ledger.migrations.length);
  assert.ok(statsEntry, 'the production ledger must include the installed-group statistics migration');
  assert.equal(statsEntry.source_status, 'present');
  assert.equal(statsEntry.source_path, `supabase/migrations/${statsMigrationName}`);
  assert.equal(ledger.production_applied_migration_count, 210);
  assert.equal(ledger.repository_migration_file_count, 210);
  assert.equal(ledger.exact_version_matches, 210);
  assert.equal(ledger.applied_migrations_missing_local_source, 0);
  assert.deepEqual(ledger.duplicate_local_versions, []);
  assert.deepEqual(ledger.unregistered_local_versions, []);
  assert.equal(moduleMap.verification.production_migration_ledger.applied, ledger.production_applied_migration_count);
  assert.equal(moduleMap.verification.production_migration_ledger.repository_sources, ledger.repository_migration_file_count);
  assert.equal(moduleMap.verification.production_migration_ledger.exact_matches, ledger.exact_version_matches);
  assert.equal(moduleMap.verification.production_migration_ledger.missing_sources, 0);
  assert.equal(moduleMap.verification.production_migration_ledger.duplicate_local_versions, 0);
  assert.equal(moduleMap.verification.production_migration_ledger.unregistered_local_versions, 0);
  assert.equal(moduleMap.production_migration_ledger.applied, ledger.production_applied_migration_count);
  assert.equal(moduleMap.production_migration_ledger.repository_sources, ledger.repository_migration_file_count);
  assert.equal(moduleMap.production_migration_ledger.exact_matches, ledger.exact_version_matches);
  assert.equal(moduleMap.production_migration_ledger.latest_version, statsMigrationVersion);
});


test('the actual Iteration 138 statistics trigger target is replaced with an install-scoped privacy guard', () => {
  const platform = fs.readFileSync(new URL('../supabase/migrations/20261122122642_rim_iteration_138_zladen_platform_schema.sql', import.meta.url), 'utf8');
  const stagedStatsFix = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218170000_rim_zladen_message_stats_install_scope.sql', import.meta.url), 'utf8');
  assert.match(platform, /create trigger rim_zladen_track_message_stats after insert on public\.chat_messages\s+for each row execute function private\.rim_zladen_track_message_stats\(\)/i);
  assert.match(stagedStatsFix, /create or replace function private\.rim_zladen_track_message_stats\(\)/i);
  assert.match(stagedStatsFix, /private\.rim_zladen_scope_is_excluded\(v_group\.e2e_mode, v_group\.is_secret\)/i);
  assert.match(stagedStatsFix, /from public\.conversation_members[\s\S]*user_id = v_bot_id/i);
  assert.match(stagedStatsFix, /least\([\s\S]*first_message_at/);
  assert.match(stagedStatsFix, /greatest\([\s\S]*last_message_at/);
});


test('Zlydia activity statistics require an active bot membership in ordinary groups', () => {
  const start = installScopedStatsFix.indexOf('CREATE OR REPLACE FUNCTION private.rim_zladen_track_member_message()');
  assert.notEqual(start, -1);
  const body = installScopedStatsFix.slice(start);
  assert.ok(body.includes('private.rim_zladen_scope_is_excluded(v_group.e2e_mode, v_group.is_secret)'));
  assert.ok(body.includes('FROM public.conversation_members'));
  assert.ok(body.includes('user_id = v_bot_id'));
  assert.ok(body.includes('least(') && body.includes('first_message_at'));
  assert.ok(body.includes('greatest(') && body.includes('last_message_at'));
});
