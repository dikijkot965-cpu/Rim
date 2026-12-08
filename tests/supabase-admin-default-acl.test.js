import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('supabase_admin default ACL remediation is owner-scoped and preserves service_role', async () => {
  const sql = await readFile(new URL('../supabase/diagnostics/rim_supabase_admin_default_acl_remediation.sql', import.meta.url), 'utf8');
  assert.match(sql, /current_user\s*<>\s*'supabase_admin'/i);
  assert.match(sql, /ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin\s+REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC/i);
  assert.match(sql, /IN SCHEMA public\s+REVOKE ALL ON TABLES FROM anon, authenticated/i);
  assert.match(sql, /IN SCHEMA public\s+REVOKE ALL ON SEQUENCES FROM anon, authenticated/i);
  assert.match(sql, /IN SCHEMA public\s+REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated/i);
  assert.match(sql, /IN SCHEMA graphql_public\s+REVOKE ALL ON TABLES FROM anon, authenticated/i);
  assert.match(sql, /IN SCHEMA graphql_public\s+REVOKE ALL ON SEQUENCES FROM anon, authenticated/i);
  assert.match(sql, /IN SCHEMA graphql_public\s+REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated/i);
  assert.match(sql, /service_role function default was unexpectedly removed/i);
  assert.doesNotMatch(sql, /^\s*(?:ALTER\s+TABLE|DROP\s+TABLE|DROP\s+FUNCTION|TRUNCATE|DELETE\s+FROM|UPDATE\s+)/im);
});

test('default ACL integration fixture creates objects after remediation and checks both exposed schemas', async () => {
  const sql = await readFile(new URL('../tests/sql/security-supabase-admin-default-acl.integration.sql', import.meta.url), 'utf8');
  assert.match(sql, /rim_supabase_admin_default_acl_remediation\.sql/i);
  assert.match(sql, /CREATE TABLE public\.rim_default_acl_probe/i);
  assert.match(sql, /CREATE TABLE graphql_public\.rim_default_acl_probe/i);
  assert.match(sql, /service_role default privileges were not preserved/i);
});
