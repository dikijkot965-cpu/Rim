import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261205094140_rim_e2e_activation_capability_context.sql', import.meta.url), 'utf8');

test('activation capability is transaction-scoped and inaccessible to API roles', () => {
  assert.match(migration, /create table if not exists private\.rim_e2e_activation_context/i);
  assert.match(migration, /primary key \(transaction_id, scope_type, scope_id\)/i);
  assert.match(migration, /revoke all on table private\.rim_e2e_activation_context from public, anon, authenticated/i);
});

test('activation guard requires a matching transaction, scope and authenticated user context', () => {
  assert.match(migration, /c\.transaction_id = pg_catalog\.txid_current\(\)/i);
  assert.match(migration, /c\.scope_id = new\.id/i);
  assert.match(migration, /c\.user_id = auth\.uid\(\)/i);
  assert.match(migration, /e2e_activation_requires_trusted_deployment/i);
});

test('only the verified activation RPC creates and consumes the private capability', () => {
  const rpc = migration.slice(migration.indexOf('create or replace function public.rim_e2e_activate_scope'));
  assert.equal((rpc.match(/insert into private\.rim_e2e_activation_context/gi) || []).length, 2);
  assert.equal((rpc.match(/delete from private\.rim_e2e_activation_context/gi) || []).length, 2);
  assert.match(rpc, /grant execute on function public\.rim_e2e_activate_scope\(text, uuid\) to authenticated/i);
  assert.match(rpc, /revoke all on function public\.rim_e2e_activate_scope\(text, uuid\) from public, anon/i);
});

test('read-only security diagnostics expose E2E capability and membership guard state', async () => {
  const diagnostic = await readFile(new URL('../supabase/diagnostics/rim_security_catalog_audit.sql', import.meta.url), 'utf8');
  assert.match(diagnostic, /private\.rim_e2e_activation_context/i);
  assert.match(diagnostic, /outstanding_context_rows/i);
  assert.match(diagnostic, /rim_guard_e2e_group_member_add/i);
  assert.match(diagnostic, /rim_guard_e2e_channel_member_add/i);
  assert.match(diagnostic, /rim_e2e_activate_scope/i);
});
