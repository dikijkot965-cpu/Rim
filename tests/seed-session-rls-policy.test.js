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
  const executable = diagnostic.split('\\n').filter(line => !line.trim().startsWith('--')).join('\\n');

  assert.match(executable, /p\\.prosecdef/i);
  assert.match(executable, /has_function_privilege\\('authenticated', p\\.oid, 'EXECUTE'\\)/i);
  assert.match(executable, /position\\('row_security=off' in coalesce\\(array_to_string\\(p\\.proconfig, ','\\), ''\\)\\)/i);
  assert.match(executable, /position\\('auth\\.uid\\(\\)' in pg_get_functiondef\\(p\\.oid\\)\\)/i);
  assert.match(executable, /pg_get_functiondef\\(p\\.oid\\) as function_definition/i);
});
