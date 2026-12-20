import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../supabase/staged/bank-contracts-v1.sql', import.meta.url), 'utf8');

const publicFunctions = [
  'rim_bank_open_deposit','rim_bank_my_deposits','rim_bank_close_deposit',
  'rim_bank_apply_for_loan','rim_bank_my_loan_applications','rim_bank_list_loan_applications',
  'rim_bank_review_loan_application','rim_bank_my_loans','rim_bank_loan_installments',
  'rim_bank_repay_loan','rim_bank_loan_payoff_quote','rim_bank_payoff_loan'
];

test('bank contract proposal is explicitly staged and never silently presented as deployed', () => {
  assert.match(sql.slice(0, 500), /STAGED ONLY/i);
  assert.match(sql, /outside supabase\/migrations/i);
  assert.doesNotMatch(sql, /create extension/i);
  assert.doesNotMatch(sql, /service_role.*secret|service_role.*key/i);
});


test('bank product locks are shared and idempotency mutexes are scoped to a request', () => {
  const body = name => {
    const start = sql.indexOf('create or replace function public.' + name);
    assert.ok(start >= 0,name + ' missing');
    const end = sql.indexOf(String.fromCharCode(10) + '$$;',start);
    assert.ok(end > start,name + ' terminator missing');
    return sql.slice(start,end);
  };
  const open = body('rim_bank_open_deposit');
  assert.ok(open.includes("pg_advisory_xact_lock(hashtextextended('bank-deposit-open:"));
  assert.ok(open.includes('where p.id=p_product_id for share'));
  assert.ok(open.includes("where currency_code=v_product.currency_code and status='active' and allow_transfers for share"));
  assert.ok(open.includes('where id=v_user_account for update'));
  assert.ok(!open.includes('where id in (v_user_account,v_bank_account)'));

  const apply = body('rim_bank_apply_for_loan');
  assert.ok(apply.includes("pg_advisory_xact_lock(hashtextextended('bank-loan-application:"));
  assert.ok(apply.includes('where p.id=p_product_id for share'));
  assert.ok(apply.includes("where currency_code=v_product.currency_code and status='active' for share"));

  for (const name of ['rim_bank_close_deposit','rim_bank_repay_loan','rim_bank_payoff_loan']) {
    const fn = body(name);
    assert.ok(fn.includes('where id=v_user_account for update'),name + ' must serialize borrower balance checks');
    assert.ok(!fn.includes('where id in (v_user_account,v_bank_'),name + ' must not take a bank-wide account mutex');
  }
  const review = body('rim_bank_review_loan_application');
  assert.ok(review.includes("where currency_code=v_app.currency_code and status='active' for update"));
  assert.ok(review.includes('where id in (v_user_account,v_bank_asset_account,v_bank_income_account) order by id for update'));
});

test('contract tables are private, RLS-enabled and not directly granted to API roles', () => {
  for (const table of ['bank_deposit_contracts','bank_loan_applications','bank_loan_contracts','bank_loan_installments']) {
    assert.match(sql, new RegExp('alter table rim_private\\.' + table + ' enable row level security','i'));
    assert.match(sql, new RegExp('rim_private\\.' + table,'i'));
  }
  assert.match(sql, /revoke all on rim_private\.bank_deposit_contracts[\s\S]*from public,anon,authenticated/i);
  assert.match(sql, /revoke all on function rim_private\.bank_round_half_even\(numeric\) from public,anon,authenticated/i);
});

test('all public contract RPCs are authenticated-only with pinned search_path', () => {
  for (const name of publicFunctions) {
    const start = sql.indexOf('create or replace function public.' + name);
    assert.ok(start >= 0, name + ' missing');
    const end = sql.indexOf('\n$$;', start);
    const body = sql.slice(start, end);
    assert.match(body, /security definer/i, name);
    assert.match(body, /set search_path = pg_catalog, auth, rim_private/i, name);
    assert.match(sql, new RegExp('revoke all on function public\\.' + name + '\\('));
    assert.match(sql, new RegExp('grant execute on function public\\.' + name + '\\([^;]+ to authenticated', 'i'));
  }
  assert.match(sql, /bank_has_permission\(v_app\.bank_id,array\['owner','chair','director','credit_manager'\]/i);
  assert.match(sql, /loan_applicant_cannot_review_own_application/i);
  assert.match(sql, /bank_loan_application_review_separation[\s\S]*reviewed_by is null or reviewed_by<>applicant_user_id/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /database accepted self-review of a loan application/i);
  const reviewStart = sql.indexOf('create or replace function public.rim_bank_review_loan_application');
  const reviewEnd = sql.indexOf('$;', reviewStart);
  assert.match(sql.slice(reviewStart, reviewEnd), /if v_actor=v_app\.applicant_user_id then[\s\S]*loan_applicant_cannot_review_own_application/i);
  assert.match(integration, /bank owner approved their own loan application/i);
  assert.ok(sql.includes('where d.user_id=auth.uid()'));
});

test('deposit lifecycle uses the immutable financial journal and currency-specific integer units', () => {
  assert.match(sql, /financial_entries\(transaction_id,account_id,currency_code,side,amount_minor_units\)/i);
  assert.match(sql, /'debit',p_amount_minor_units/i);
  assert.match(sql, /'credit',p_amount_minor_units/i);
  assert.match(sql, /bank_round_half_even/i);
  assert.match(sql, /early_deposit_withdrawal_not_allowed/i);
  assert.match(sql, /currency_supply_cap_exceeded/i);
  assert.match(sql, /idempotency_key_payload_mismatch/i);
});

test('deposit and loan application retries resolve before mutable catalogue availability checks', () => {
  const depositStart = sql.indexOf('create or replace function public.rim_bank_open_deposit');
  const depositEnd = sql.indexOf('$;', depositStart);
  const depositBody = sql.slice(depositStart, depositEnd);
  assert.ok(depositBody.indexOf("'bank-deposit-open'") < depositBody.indexOf('select p.* into v_product'));
  const loanStart = sql.indexOf('create or replace function public.rim_bank_apply_for_loan');
  const loanEnd = sql.indexOf('$;', loanStart);
  const loanBody = sql.slice(loanStart, loanEnd);
  assert.ok(loanBody.indexOf("'bank-loan-application'") < loanBody.indexOf('select p.* into v_product'));
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /deposit idempotency replay failed after product pause/i);
  assert.match(integration, /loan application idempotency replay failed after product pause/i);
});

test('deposit-open idempotent replay reports the current contract state', () => {
  const start = sql.indexOf('create or replace function public.rim_bank_open_deposit');
  const end = sql.indexOf('$;', start);
  const body = sql.slice(start, end);
  assert.match(body, /select id,status into v_contract,v_contract_status from rim_private\.bank_deposit_contracts/i);
  assert.match(body, /'status',v_contract_status,'replayed',true/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /opening replay did not return the current closed contract state/i);
});

test('zero-interest deposit closure never writes zero-value ledger entries', () => {
  const closeStart = sql.indexOf('create or replace function public.rim_bank_close_deposit');
  const closeEnd = sql.indexOf('$;', closeStart);
  const closeBody = sql.slice(closeStart, closeEnd);
  assert.match(closeBody, /if v_interest>0 then[\s\S]*'debit',v_interest/i);
  assert.match(closeBody, /if v_penalty>0 then[\s\S]*'credit',v_penalty/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /0 percent test deposit/i);
  assert.match(integration, /zero-interest deposit failed to settle/i);
});

test('borrower deposit listing exposes the accepted early-withdrawal terms', () => {
  const start = sql.indexOf('create or replace function public.rim_bank_my_deposits');
  const end = sql.indexOf('$;',start);
  const body = sql.slice(start,end);
  assert.match(body,/early_withdrawal_allowed boolean/i);
  assert.match(body,/early_withdrawal_penalty_basis_points integer/i);
  assert.match(body,/d\.early_withdrawal_allowed/i);
  assert.match(body,/d\.early_withdrawal_penalty_basis_points/i);
});

test('deposit contracts preserve the exact product terms accepted at opening', () => {
  for (const column of [
    'annual_rate_basis_points','term_days','day_count_basis','compounding',
    'early_withdrawal_allowed','early_withdrawal_penalty_basis_points'
  ]) assert.ok(sql.includes(column), column);
  const openStart = sql.indexOf('create or replace function public.rim_bank_open_deposit');
  const openEnd = sql.indexOf('$$;', openStart);
  const openBody = sql.slice(openStart, openEnd);
  assert.ok(openBody.includes('v_product.annual_rate_basis_points'));
  assert.ok(openBody.includes('v_product.early_withdrawal_penalty_basis_points'));
  const closeStart = sql.indexOf('create or replace function public.rim_bank_close_deposit');
  const closeEnd = sql.indexOf('$$;', closeStart);
  const closeBody = sql.slice(closeStart, closeEnd);
  assert.ok(closeBody.includes('v_contract.annual_rate_basis_points'));
  assert.ok(closeBody.includes('v_contract.term_days'));
  assert.ok(closeBody.includes('v_contract.early_withdrawal_allowed'));
  assert.equal(closeBody.includes('v_product.'), false);
});

test('deposit maturity is measured in complete elapsed 24-hour periods, not calendar dates', () => {
  const closeStart = sql.indexOf('create or replace function public.rim_bank_close_deposit');
  const closeEnd = sql.indexOf('$;', closeStart);
  const closeBody = sql.slice(closeStart, closeEnd);
  assert.match(closeBody, /floor\(extract\(epoch from \(least\(now\(\),v_contract\.maturity_at\)-v_contract\.opened_at\)\)\/86400\)::integer/i);
  assert.match(closeBody, /v_days<v_contract\.term_days[\s\S]*early_deposit_withdrawal_not_allowed/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /date_trunc\('day',now\(\)\)-interval '1 second'/i);
  assert.match(integration, /premature_deposit_close_was_allowed/i);
});

test('loan application, disbursement and repayment have bounded state transitions and balanced postings', () => {
  assert.match(sql, /status text not null default 'pending' check \(status in \('pending','approved','declined','cancelled'\)\)/i);
  assert.match(sql, /loan_application_already_reviewed/i);
  assert.match(sql, /bank_credit_management_required/i);
  assert.match(sql, /bank_build_loan_schedule/i);
  assert.match(sql, /repayment_exceeds_next_installment/i);
  assert.match(sql, /insufficient_available_balance/i);
  assert.match(sql, /late_fee_assessed_minor_units/i);
  assert.match(sql, /loan\.disbursed/i);
  assert.match(sql, /loan\.repayment_posted/i);
});

test('loan applications and contracts retain accepted pricing and repayment terms', () => {
  for (const column of [
    'annual_rate_basis_points','term_months','repayment_method',
    'origination_fee_basis_points','late_fee_basis_points','maximum_late_fee_minor_units'
  ]) assert.ok(sql.includes(column), column);
  const applyStart = sql.indexOf('create or replace function public.rim_bank_apply_for_loan');
  const applyEnd = sql.indexOf('$$;', applyStart);
  const applyBody = sql.slice(applyStart, applyEnd);
  assert.ok(applyBody.includes('v_product.annual_rate_basis_points'));
  const reviewStart = sql.indexOf('create or replace function public.rim_bank_review_loan_application');
  const reviewEnd = sql.indexOf('$$;', reviewStart);
  const reviewBody = sql.slice(reviewStart, reviewEnd);
  assert.ok(reviewBody.includes('v_app.annual_rate_basis_points'));
  assert.ok(reviewBody.includes('v_app.origination_fee_basis_points'));
  const repayStart = sql.indexOf('create or replace function public.rim_bank_repay_loan');
  const repayEnd = sql.indexOf('$$;', repayStart);
  const repayBody = sql.slice(repayStart, repayEnd);
  assert.ok(repayBody.includes('v_contract.late_fee_basis_points'));
  assert.equal(repayBody.includes('v_product.late_fee_basis_points'), false);
  assert.equal(repayBody.includes('v_product.maximum_late_fee_minor_units'), false);
});

test('integration workflow executes the staged contract SQL in disposable PostgreSQL 17', () => {
  const workflow = readFileSync(new URL('../.github/workflows/financial-ledger-integration.yml', import.meta.url), 'utf8');
  assert.match(workflow, /postgres:17/);
  assert.match(workflow, /supabase\/staged\/bank-contracts-v1\.sql/);
  assert.match(workflow, /tests\/sql\/bank-contracts\.integration\.sql/);
});


test('early loan payoff is owner-scoped, idempotent and waives future scheduled interest', () => {
  const quoteStart = sql.indexOf('create or replace function public.rim_bank_loan_payoff_quote');
  const quoteEnd = sql.indexOf('$$;', quoteStart);
  const quoteBody = sql.slice(quoteStart, quoteEnd);
  assert.match(quoteBody, /borrower_user_id=v_actor/i);
  assert.match(quoteBody, /due_at<=current_date/i);
  assert.match(quoteBody, /future_interest_waived_minor_units/i);
  const payoffStart = sql.indexOf('create or replace function public.rim_bank_payoff_loan');
  const payoffEnd = sql.indexOf('$$;', payoffStart);
  const payoffBody = sql.slice(payoffStart, payoffEnd);
  assert.match(payoffBody, /for update/i);
  assert.match(payoffBody, /idempotency_key_payload_mismatch/i);
  assert.match(payoffBody, /insufficient_available_balance/i);
  assert.match(payoffBody, /loan\.early_payoff_posted/i);
  assert.match(payoffBody, /outstanding_principal_minor_units=0/i);
  assert.match(payoffBody, /future_interest_waived_minor_units/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /early payoff did not waive future scheduled interest/i);
  assert.match(integration, /early loan payoff idempotency replay failed/i);
});


test('loan early repayment permission is snapshotted and enforced by quote and settlement', () => {
  assert.match(sql, /early_repayment_allowed boolean not null/i);
  const applyStart = sql.indexOf('create or replace function public.rim_bank_apply_for_loan');
  const applyEnd = sql.indexOf('$$;', applyStart);
  const applyBody = sql.slice(applyStart, applyEnd);
  assert.match(applyBody, /v_product\.early_repayment_allowed/i);
  const reviewStart = sql.indexOf('create or replace function public.rim_bank_review_loan_application');
  const reviewEnd = sql.indexOf('$$;', reviewStart);
  const reviewBody = sql.slice(reviewStart, reviewEnd);
  assert.match(reviewBody, /v_app\.early_repayment_allowed/i);
  const quoteStart = sql.indexOf('create or replace function public.rim_bank_loan_payoff_quote');
  const quoteEnd = sql.indexOf('$$;', quoteStart);
  assert.match(sql.slice(quoteStart, quoteEnd), /not v_contract\.early_repayment_allowed/i);
  const payoffStart = sql.indexOf('create or replace function public.rim_bank_payoff_loan');
  const payoffEnd = sql.indexOf('$$;', payoffStart);
  assert.match(sql.slice(payoffStart, payoffEnd), /early_loan_repayment_not_allowed/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /early_repayment_allowed=false/i);
  assert.match(integration, /did not preserve the accepted early repayment permission/i);
});


test('early payoff records waived interest on installments and exposes it in the borrower schedule', () => {
  assert.match(sql, /interest_waived_minor_units bigint not null default 0/i);
  assert.match(sql, /interest_paid_minor_units\+interest_waived_minor_units <= interest_due_minor_units/i);
  const scheduleStart = sql.indexOf('create or replace function public.rim_bank_loan_installments');
  const scheduleEnd = sql.indexOf('$$;', scheduleStart);
  const scheduleBody = sql.slice(scheduleStart, scheduleEnd);
  assert.match(scheduleBody, /i\.interest_waived_minor_units/i);
  const payoffStart = sql.indexOf('create or replace function public.rim_bank_payoff_loan');
  const payoffEnd = sql.indexOf('$$;', payoffStart);
  assert.match(sql.slice(payoffStart, payoffEnd), /interest_waived_minor_units=case when due_at>current_date/i);
  const integration = readFileSync(new URL('../tests/sql/bank-contracts.integration.sql', import.meta.url), 'utf8');
  assert.match(integration, /installment interest waivers do not reconcile/i);
});
