import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('NULL-action RPC audit is scoped, diagnostic-only, and exposes required guard markers', async () => {
  const sql = await readFile(new URL('../supabase/diagnostics/rim_rpc_null_action_audit.sql', import.meta.url), 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  assert.match(executable, /app_respond_friend_request/i);
  assert.match(executable, /rim_channel_moderate_member/i);
  assert.match(executable, /has_null_sensitive_not_in/i);
  assert.match(executable, /has_explicit_action_null_guard/i);
  assert.match(executable, /has_explicit_caller_null_guard/i);
  assert.match(executable, /pg_catalog\.pg_get_functiondef\(oid\)/i);
  assert.match(executable, /has_function_privilege\('anon', p\.oid, 'EXECUTE'\)/i);
  assert.match(executable, /has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\)/i);
  assert.doesNotMatch(executable, /^\s*(?:insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/im);
});
