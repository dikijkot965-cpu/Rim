import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = '../supabase/migrations/20261120143823_rim_iteration_129_vault_seed_only_auth.sql';
const realtimeMigration = '../supabase/migrations/20261120145634_rim_seed_only_realtime_session_gate.sql';

test('seed-only session gate is restrictive, never an alternative permissive access path', async () => {
  const [source, realtime] = await Promise.all([
    readFile(new URL(migration, import.meta.url), 'utf8'),
    readFile(new URL(realtimeMigration, import.meta.url), 'utf8')
  ]);

  const executable = source.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');
  const realtimeExecutable = realtime.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  assert.match(executable, /create policy rim_seed_only_session_gate on %I\.%I as restrictive for all to authenticated/i);
  assert.match(executable, /using \(private\.rim_seed_session_authorized\(\)\) with check \(private\.rim_seed_session_authorized\(\)\)/i);
  assert.match(executable, /create policy rim_seed_only_session_gate on storage\.objects as restrictive for all to authenticated/i);
  assert.match(realtimeExecutable, /create policy rim_seed_only_session_gate on realtime\.messages\s+as restrictive for all to authenticated/i);
});

test('seed-only session gate is present in the production RLS catalog only as restrictive policies', async () => {
  const diagnostic = await readFile(new URL('../supabase/diagnostics/rim_security_catalog_audit.sql', import.meta.url), 'utf8');
  assert.match(diagnostic, /rim_seed_only_session_gate/i);
  assert.match(diagnostic, /non_restrictive_seed_gate_count/i);
});


test('SECURITY DEFINER helpers that disable row security expose their authorization predicates to audit', async () => {
  const diagnostic = await readFile(new URL('../supabase/diagnostics/rim_security_catalog_audit.sql', import.meta.url), 'utf8');

  assert.match(diagnostic, /p\.prosecdef/i);
  assert.match(diagnostic, /has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\)/i);
  assert.match(diagnostic, /position\('row_security=off' in coalesce\(array_to_string\(p\.proconfig, ','\), ''\)\)/i);
  assert.match(diagnostic, /position\('auth\.uid\(\)' in pg_catalog\.pg_get_functiondef\(p\.oid\)\)/i);
  assert.match(diagnostic, /pg_catalog\.pg_get_functiondef\(p\.oid\) as function_definition/i);
});

test('seed-only session registry diagnostic detects stale or mismatched Auth sessions without mutation', async () => {
  const diagnostic = await readFile(new URL('../supabase/diagnostics/rim_seed_only_session_registry_audit.sql', import.meta.url), 'utf8');
  assert.match(diagnostic, /left join auth\.sessions a on a\.id = s\.session_id/i);
  assert.match(diagnostic, /missing_auth_session_rows/i);
  assert.match(diagnostic, /owner_mismatch_rows/i);
  assert.match(diagnostic, /auth_session_user_id is distinct from user_id/i);
  assert.match(diagnostic, /missing_seed_account_rows/i);
  assert.doesNotMatch(diagnostic, /^\s*(insert|update|delete|alter|drop|truncate)\b/im);
});

test('Auth session deletion atomically removes only its matching Seed-only registry row', async () => {
  const migrationSql = await readFile(new URL('../supabase/migrations/20261206120000_rim_seed_only_session_registry_auth_cleanup.sql', import.meta.url), 'utf8');
  const executable = migrationSql.split('\\n').filter(line => !line.trim().startsWith('--')).join('\\n');

  assert.match(executable, /create or replace function private\\.rim_cleanup_seed_only_session_registry\\(\\)/i);
  assert.match(executable, /security definer/i);
  assert.match(executable, /set search_path = ''/i);
  assert.match(executable, /delete from private\\.rim_seed_only_sessions\\s+where session_id = old\\.id\\s+and user_id = old\\.user_id/i);
  assert.match(executable, /after delete on auth\\.sessions\\s+for each row\\s+execute function private\\.rim_cleanup_seed_only_session_registry\\(\\)/i);
  assert.match(executable, /revoke all on function private\\.rim_cleanup_seed_only_session_registry\\(\\) from public, anon, authenticated, service_role/i);
  assert.doesNotMatch(executable, /grant\\s+execute/i);
});
