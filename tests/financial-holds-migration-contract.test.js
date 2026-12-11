import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/staged/financial-holds-v1.sql', import.meta.url), 'utf8');

test('hold history RPC is explicitly staged', () => {
  assert.match(sql.slice(0,250),/STAGED ONLY/i);
  assert.match(sql,/not deployed until migration gate clears/i);
});

test('hold history is derived from the authenticated user account and has no direct table grants', () => {
  assert.match(sql,/security definer/i);
  assert.match(sql,/set search_path = pg_catalog, auth, rim_private/i);
  assert.match(sql,/a\.owner_type='user' and a\.owner_id=auth\.uid\(\)/i);
  assert.match(sql,/revoke all on function public\.rim_finance_my_holds\(\) from public,anon,authenticated/i);
  assert.match(sql,/grant execute on function public\.rim_finance_my_holds\(\) to authenticated/i);
});

test('hold history is covered by disposable PostgreSQL integration tests', () => {
  const workflow = readFileSync(new URL('../.github/workflows/financial-ledger-integration.yml', import.meta.url), 'utf8');
  assert.match(workflow,/supabase\/staged\/financial-holds-v1\.sql/);
  assert.match(workflow,/tests\/sql\/financial-holds\.integration\.sql/);
});
