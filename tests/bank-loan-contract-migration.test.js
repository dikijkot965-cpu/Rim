import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/archive/unapplied/20261213170000_rim_bank_loan_contracts_v1.sql', import.meta.url), 'utf8');

test('bank loan contracts remain staged and are not represented as a production migration', () => {
  assert.match(migration.slice(0, 500), /STAGED ONLY/i);
});

test('loan contract and installment data are private and borrower-scoped', () => {
  for (const table of ['bank_loan_contracts','bank_loan_installments']) {
    assert.match(migration, new RegExp('alter table rim_private\\.' + table + ' enable row level security','i'));
    assert.match(migration, new RegExp('revoke all on rim_private\\.bank_loan_contracts,rim_private\\.bank_loan_installments from public,anon,authenticated','i'));
  }
  assert.match(migration, /where l\.borrower_user_id=auth\.uid\(\)/i);
  assert.match(migration, /borrower_user_id=v_actor/i);
});

test('loan open, schedule, history and repayment RPCs have pinned search paths and least privilege', () => {
  const functions = [
    ['rim_bank_open_loan','uuid,bigint,date,text'],
    ['rim_bank_my_loans','integer'],
    ['rim_bank_loan_schedule','uuid'],
    ['rim_bank_repay_loan','uuid,bigint,text']
  ];
  for (const [name, signature] of functions) {
    const start = migration.indexOf('create or replace function public.' + name);
    const end = migration.indexOf('$function$;', start);
    const body = migration.slice(start, end);
    assert.notEqual(start, -1, name);
    assert.match(body, /security definer/i, name);
    assert.match(body, /set search_path = pg_catalog, auth, rim_private/i, name);
    assert.match(migration, new RegExp('revoke all on function public\\.' + name + '\\(' + signature + '\\) from public,anon,authenticated','i'));
    assert.match(migration, new RegExp('grant execute on function public\\.' + name + '\\(' + signature + '\\) to authenticated','i'));
  }
});

test('loan origination is idempotent, validates active bank/product and rejects RUB', () => {
  const start = migration.indexOf('create or replace function public.rim_bank_open_loan');
  const end = migration.indexOf('$function$;', start);
  const body = migration.slice(start, end);
  assert.match(body, /pg_advisory_xact_lock/i);
  assert.match(body, /where id=p_product_id and status='active'/i);
  assert.match(body, /p_first_payment_due_date<current_date/i);
  assert.match(body, /p_first_payment_due_date>\(current_date\+interval '1 month'\)::date/i);
  assert.match(body, /v_bank\.status<>'active'/i);
  assert.match(body, /rub_bank_loan_requires_external_settlement/i);
  assert.match(body, /early_repayment_not_available_in_v1/i);
  assert.match(body, /bank_loan_amount_out_of_range/i);
  assert.match(body, /bank_loan_fee_exceeds_disbursement/i);
});

test('loan contract terms and amortization schedule cannot be rewritten or deleted', () => {
  assert.match(migration, /bank_loan_contract_terms_are_immutable/i);
  assert.match(migration, /new\.first_payment_due_date[\s\S]*?old\.first_payment_due_date/i);
  assert.match(migration, /bank_loan_contracts_immutable_terms/i);
  assert.match(migration, /bank_loan_schedule_terms_are_immutable/i);
  assert.match(migration, /bank_loan_installments_immutable_terms/i);
  assert.match(migration, /bank_loan_installment_payments_cannot_decrease/i);
  assert.match(migration, /bank_loan_late_fee_assessment_is_immutable/i);
});

test('loan product guard rejects RUB and unsupported early-repayment promises at catalogue write time', () => {
  const start = migration.indexOf('create or replace function rim_private.guard_rub_bank_loan_product');
  const end = migration.indexOf('$function$;', start);
  const body = migration.slice(start, end);
  assert.notEqual(start, -1);
  assert.match(body, /new\.currency_code in \('RUB','RUB-RIM'\)/i);
  assert.match(body, /new\.early_repayment_allowed/i);
  assert.match(body, /early_repayment_not_available_in_v1/i);
  assert.match(body, /bank_loan_origination_fee_must_be_less_than_principal/i);
  assert.match(migration, /before insert or update of currency_code,early_repayment_allowed on rim_private\.bank_loan_products/i);
});

test('loan amortization uses integer minor units, half-even rounding and exact final principal', () => {
  assert.match(migration, /rim_private\.round_half_even/i);
  assert.match(migration, /v_rate:=v_product\.annual_rate_basis_points::numeric\/120000/i);
  assert.match(migration, /v_due_date:=\(p_first_payment_due_date\+make_interval\(months=>v_i-1\)\)::date/i);
  assert.match(migration, /if v_i=v_product\.term_months then\s+v_principal_due:=v_outstanding/i);
  assert.match(migration, /v_payment:=ceil\(p_principal_minor_units::numeric\/v_product\.term_months\)::bigint/i);
  assert.match(migration, /unique\(contract_id,installment_number\)/i);
});

test('borrower schedule derives overdue status from the due date without a background job', () => {
  const start = migration.indexOf('create or replace function public.rim_bank_loan_schedule');
  const end = migration.indexOf('$function$;', start);
  const body = migration.slice(start, end);
  assert.match(body, /when s\.due_date<current_date then 'overdue'/i);
  assert.match(body, /when s\.status='paid' then 'paid'/i);
  assert.match(body, /s\.principal_paid_minor_units>0 or s\.interest_paid_minor_units>0/i);
});

test('repayment allocates capped overdue fees, interest and principal in a deterministic order', () => {
  const start = migration.indexOf('create or replace function public.rim_bank_repay_loan');
  const end = migration.indexOf('$function$;', start);
  const body = migration.slice(start, end);
  assert.match(body, /pg_advisory_xact_lock/i);
  assert.match(body, /maximum_late_fee_minor_units-v_contract\.late_fees_assessed_minor_units/i);
  assert.match(body, /due_date<current_date/i);
  assert.match(body, /v_alloc_fee:=least/i);
  assert.match(body, /v_alloc_interest:=least/i);
  assert.match(body, /v_alloc_principal:=least/i);
  assert.match(body, /bank_loan_payment_exceeds_due_amount/i);
  assert.match(body, /insufficient_available_balance/i);
});

test('loan disbursement and repayment post balanced double-entry journals', () => {
  assert.match(migration, /'bank_loan_disbursement','Bank loan disbursed'/i);
  assert.match(migration, /'bank_loan_repayment','Bank loan repayment'/i);
  assert.match(migration, /'debit',p_principal_minor_units\),[\s\S]*?'credit',v_net/i);
  assert.match(migration, /'debit',p_amount_minor_units/i);
  assert.match(migration, /v_bank_asset,v_contract\.currency_code,'credit',v_principal_paid/i);
  assert.match(migration, /v_bank_interest_income,v_contract\.currency_code,'credit',v_interest_paid/i);
});
