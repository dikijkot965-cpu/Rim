import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('postgres-owned public defaults deny API roles while preserving service_role', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261205075215_rim_postgres_public_default_acl_revoke_api_roles.sql', import.meta.url), 'utf8');
  assert.match(sql, /alter default privileges for role postgres in schema public/i);
  assert.match(sql, /revoke all on tables from anon, authenticated/i);
  assert.match(sql, /revoke all on sequences from anon, authenticated/i);
  assert.match(sql, /revoke execute on functions from public, anon, authenticated/i);
  assert.doesNotMatch(sql, /revoke[^;]*service_role/i);
  assert.match(sql, /supabase_admin require a separate supported administrative path/i);
});
