import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/archive/unapplied/20261222130000_rim_financial_hold_history_v1.sql', import.meta.url), 'utf8');

test('hold history RPC is staged and read-only', () => {
  assert.match(sql.slice(0,250), /STAGED \/ UNAPPLIED/i);
  assert.match(sql, /language plpgsql stable security definer/i);
  assert.match(sql, /set search_path = pg_catalog, auth, rim_private/i);
  assert.match(sql, /limit 100/i);
});

test('hold history is derived only from the authenticated user liability accounts', () => {
  assert.match(sql, /auth\.uid\(\) is null/i);
  assert.match(sql, /a\.owner_type='user' and a\.owner_id=auth\.uid\(\) and a\.account_type='liability'/i);
  assert.match(sql, /revoke all on function public\.rim_finance_my_holds\(\) from public,anon,authenticated/i);
  assert.match(sql, /grant execute on function public\.rim_finance_my_holds\(\) to authenticated/i);
  assert.doesNotMatch(sql, /insert into rim_private\.financial_entries|update rim_private\.financial_accounts|delete from rim_private\.financial_holds/i);
});

test('hold history has disposable PostgreSQL integration coverage', () => {
  const workflow = readFileSync(new URL('../.github/workflows/financial-ledger-integration.yml', import.meta.url), 'utf8');
  assert.match(workflow, /supabase\/archive\/unapplied\/20261222130000_rim_financial_hold_history_v1\.sql/);
  assert.match(workflow, /tests\/sql\/financial-holds\.integration\.sql/);
});
