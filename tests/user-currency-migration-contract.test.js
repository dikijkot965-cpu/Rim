import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/staged/user-currencies-v1.sql', import.meta.url), 'utf8');

test('user-issued currency proposal is explicitly staged and not a production migration', () => {
  assert.match(sql.slice(0,300), /STAGED ONLY/i);
  assert.match(sql, /not an executable migration and not deployed/i);
  assert.doesNotMatch(sql, /create extension/i);
});

test('user currency creation is authenticated, bounded and issuer-owned', () => {
  const start = sql.indexOf('create or replace function public.rim_finance_create_my_currency');
  const end = sql.indexOf('\n$$;',start);
  const body = sql.slice(start,end);
  assert.ok(start>=0);
  assert.match(body,/security definer/i);
  assert.match(body,/set search_path = pg_catalog, auth, rim_private/i);
  assert.match(body,/auth\.uid\(\)/);
  assert.match(body,/p_fraction_digits not between 0 and 6/i);
  assert.match(body,/currency_issuer_limit_reached/i);
  assert.match(body,/issuer_user_id,max_supply_minor_units/i);
  assert.match(body,/owner_type,owner_id,currency_code,account_type/i);
  assert.match(body,/values\('issuer',v_actor,p_currency_code,'asset'\)/i);
  assert.doesNotMatch(body,/values\('central_bank',v_actor,p_currency_code,'asset'\)/i);
});

test('only the authenticated issuer can issue, and supply cap/idempotency are server-enforced', () => {
  const start = sql.indexOf('create or replace function public.rim_finance_issue_my_currency');
  const end = sql.indexOf('\n$$;',start);
  const body = sql.slice(start,end);
  assert.ok(start>=0);
  assert.match(body,/security definer/i);
  assert.match(body,/set search_path = pg_catalog, auth, rim_private/i);
  assert.match(body,/v_issuer is distinct from v_actor/i);
  assert.match(body,/currency_issuer_required/i);
  assert.match(body,/owner_type='issuer' and owner_id=v_actor/i);
  assert.doesNotMatch(body,/owner_type='central_bank' and owner_id=v_actor/i);
  assert.match(body,/currency_supply_cap_exceeded/i);
  assert.match(body,/idempotency_key_payload_mismatch/i);
  assert.match(body,/financial_entries\(transaction_id,account_id,currency_code,side,amount_minor_units\)/i);
  assert.match(body,/total_supply_minor_units=total_supply_minor_units\+p_amount_minor_units/i);
});

test('issuer list returns only currencies owned by auth.uid and API roles cannot read private tables', () => {
  assert.ok(sql.includes('where c.issuer_user_id=auth.uid()'));
  assert.match(sql,/revoke all on function public\.rim_finance_create_my_currency\(/i);
  assert.match(sql,/revoke all on function public\.rim_finance_my_issued_currencies\(/i);
  assert.match(sql,/revoke all on function public\.rim_finance_issue_my_currency\(/i);
  assert.match(sql,/grant execute on function public\.rim_finance_create_my_currency\([^;]+ to authenticated/i);
  assert.match(sql,/grant execute on function public\.rim_finance_issue_my_currency\([^;]+ to authenticated/i);
});

test('user currency SQL is executed only in disposable PostgreSQL integration workflow', () => {
  const workflow = readFileSync(new URL('../.github/workflows/financial-ledger-integration.yml', import.meta.url), 'utf8');
  assert.match(workflow,/supabase\/staged\/user-currencies-v1\.sql/);
  assert.match(workflow,/tests\/sql\/user-currencies\.integration\.sql/);
});
