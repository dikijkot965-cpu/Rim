import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('unindexed foreign-key diagnostic is read-only and checks usable leading B-tree keys', async () => {
  const sql = await readFile(new URL('../supabase/diagnostics/rim_unindexed_fk_audit.sql', import.meta.url), 'utf8');
  const executable = sql.split('\n').filter(line => !line.trim().startsWith('--')).join('\n');

  assert.match(executable, /with foreign_keys as/i);
  assert.match(executable, /c\.contype\s*=\s*'f'/i);
  assert.match(executable, /unnest\(c\.conkey\) with ordinality/i);
  assert.match(executable, /unnest\(c\.confkey\) with ordinality/i);
  assert.match(executable, /i\.indisvalid\s+and\s+i\.indisready/i);
  assert.match(executable, /i\.indpred is null/i);
  assert.match(executable, /i\.indexprs is null/i);
  assert.match(executable, /access_method\.amname\s*=\s*'btree'/i);
  assert.match(executable, /i\.indnkeyatts\s*>=\s*cardinality\(fk\.conkey\)/i);
  assert.match(executable, /array_agg\(i\.indkey\[position\]::smallint order by position\)/i);
  assert.match(executable, /pg_stat_user_tables/i);
  assert.match(executable, /stats\.seq_scan/i);
  assert.match(executable, /stats\.idx_scan/i);
  assert.doesNotMatch(executable, /^\s*(?:insert|update|delete|alter|drop|create|grant|revoke|truncate)\b/im);
});
