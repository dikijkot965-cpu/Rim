import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('SECURITY DEFINER inventory exposes executable public RPC definitions and security metadata', async () => {
  const sql = await readFile(new URL('../supabase/diagnostics/rim_security_definer_inventory.sql', import.meta.url), 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  assert.match(executable, /pg_catalog\.pg_get_functiondef\(p\.oid\) as function_definition/i);
  assert.match(executable, /pg_catalog\.pg_get_userbyid\(p\.proowner\)/i);
  assert.match(executable, /p\.prosecdef/i);
  assert.match(executable, /has_explicit_search_path/i);
  assert.match(executable, /as settings\(setting\)/i);
  assert.match(executable, /has_function_privilege\('anon', p\.oid, 'EXECUTE'\)/i);
  assert.match(executable, /has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\)/i);
  assert.match(executable, /references_auth_uid/i);
  assert.match(executable, /references_auth_jwt/i);
  assert.match(executable, /n\.nspname = 'public'/i);
  assert.match(executable, /p\.prosecdef/i);
  assert.doesNotMatch(executable, /^\s*(?:insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/im);
});
