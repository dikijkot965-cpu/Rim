import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const executable = sql => sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

test('API roles cannot truncate, create triggers, add references, or maintain public tables', async () => {
  const sql = executable(await read('../supabase/migrations/20261205082200_rim_revoke_non_app_table_privileges.sql'));
  assert.match(sql, /revoke\s+truncate\s*,\s*trigger\s*,\s*references\s*,\s*maintain\s+on\s+all\s+tables\s+in\s+schema\s+public\s+from\s+anon\s*,\s*authenticated/i);
  assert.doesNotMatch(sql, /service_role/i);
  assert.doesNotMatch(sql, /revoke\s+(all|select|insert|update|delete)\b/i);
});

test('API roles retain sequence USAGE but cannot call setval through UPDATE privilege', async () => {
  const sql = executable(await read('../supabase/migrations/20261205082213_rim_revoke_api_sequence_setval.sql'));
  assert.match(sql, /revoke\s+update\s+on\s+all\s+sequences\s+in\s+schema\s+public\s+from\s+anon\s*,\s*authenticated/i);
  assert.doesNotMatch(sql, /revoke\s+usage/i);
  assert.doesNotMatch(sql, /service_role/i);
});
