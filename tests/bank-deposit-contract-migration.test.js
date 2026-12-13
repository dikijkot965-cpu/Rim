import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/archive/unapplied/20261213150000_rim_bank_deposit_contracts_v1.sql', import.meta.url), 'utf8');

test('bank deposit contracts remain staged and are not represented as a production migration', () => {
  assert.match(migration.slice(0, 500), /STAGED ONLY/i);
  assert.match(migration, /archive\/unapplied/);
  assert.doesNotMatch(migration, /payment_provider|external_settlement_completed/i);
});

test('deposit contract records are private and customer history is owner-scoped', () => {
  assert.match(migration, /alter table rim_private\.bank_deposit_contracts enable row level security/i);
  assert.match(migration, /revoke all on rim_private\.bank_deposit_contracts from public,anon,authenticated/i);
  assert.match(migration, /where d\.customer_user_id=auth\.uid\(\)/i);
  assert.match(migration, /rim_bank_my_deposits\(integer\)/i);
});

test('deposit open and close are authenticated, pinned RPCs with serialized idempotency', () => {
  for (const [name, signature] of [
    ['rim_bank_open_deposit', 'uuid,bigint,text'],
    ['rim_bank_close_deposit', 'uuid,text']
  ]) {
    const start = migration.indexOf('create or replace function public.' + name);
    assert.notEqual(start, -1, name);
    const end = migration.indexOf('$function$;', start);
    const body = migration.slice(start, end);
    assert.match(body, /security definer/i, name);
    assert.match(body, /set search_path = pg_catalog, auth, rim_private/i, name);
    assert.match(body, /auth\.uid\(\)/i, name);
    assert.match(body, /pg_advisory_xact_lock/i, name);
    assert.match(migration, new RegExp('revoke all on function public\\.' + name + '\\(' + signature.replaceAll(',', ',') + '\\) from public,anon,authenticated', 'i'));
    assert.match(migration, new RegExp('grant execute on function public\\.' + name + '\\(' + signature + '\\) to authenticated', 'i'));
  }
});

test('deposit history RPC is authenticated, bounded and exposes only the caller contract rows', () => {
  const start = migration.indexOf('create or replace function public.rim_bank_my_deposits');
  const end = migration.indexOf('$function$;', start);
  const body = migration.slice(start, end);
  assert.notEqual(start, -1);
  assert.match(body, /stable security definer/i);
  assert.match(body, /set search_path = pg_catalog, auth, rim_private/i);
  assert.match(body, /where d\.customer_user_id\s*=\s*auth\.uid\(\)/i);
  assert.match(body, /limit least\\(greatest\\(coalesce\\(p_limit,50\\),1\\),100\\)/i);
  assert.match(migration, /revoke all on function public\\.rim_bank_my_deposits\\(integer\\) from public,anon,authenticated/i);
  assert.match(migration, /grant execute on function public\\.rim_bank_my_deposits\\(integer\\) to authenticated/i);
});

test('deposit opening checks available balance after locking wallet and posts balanced ledger entries', () => {
  assert.match(migration, /for update;[\s\S]*?v_balance[\s\S]*?v_reserved[\s\S]*?insufficient_available_balance/i);
  assert.match(migration, /'bank_deposit_open','Bank deposit opened'/i);
  assert.match(migration, /'debit',p_principal_minor_units\),[\s\S]*?'credit',p_principal_minor_units/i);
  assert.match(migration, /update rim_private\.financial_transactions set status='posted'/i);
});

test('RUB is never treated as an internally settled bank deposit asset', () => {
  assert.match(migration, /rub_bank_deposit_requires_external_settlement/i);
  assert.match(migration, /new\.currency_code in \('RUB','RUB-RIM'\)/i);
});

test('maturity and early-close calculations use bounded days and half-even integer rounding', () => {
  assert.match(migration, /rim_private\.round_half_even/i);
  assert.match(migration, /least\(v_contract\.term_days/i);
  assert.match(migration, /early_withdrawal_penalty_basis_points/i);
  assert.match(migration, /greatest\(0,v_gross_interest-v_penalty\)/i);
});

test('contract close journals principal, interest and early-close penalty before marking closed', () => {
  assert.match(migration, /'bank_deposit_close','Bank deposit closed'/i);
  assert.match(migration, /v_bank_expense[\s\S]*?v_bank_liability[\s\S]*?v_wallet/i);
  assert.match(migration, /v_bank_income[\s\S]*?'credit',v_penalty/i);
  assert.match(migration, /set status='closed',closed_transaction_id=v_tx,closed_at=clock_timestamp\(\)/i);
  assert.match(migration, /deposit\.closed/i);
});
