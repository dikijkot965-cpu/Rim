\set ON_ERROR_STOP on
\i supabase/staged/bank-contracts-v1.sql

-- All fixtures run in the disposable PostgreSQL 17 CI database.
set role authenticated;
do $bank_contract_setup$
declare
  bank uuid; deposit_product uuid; early_deposit_product uuid; zero_interest_product uuid; loan_product uuid;
  deposit jsonb; early_deposit jsonb; application uuid; self_application uuid; approved jsonb;
  admin_id constant uuid:='00000000-0000-4000-8000-000000000001';
  borrower constant uuid:='00000000-0000-4000-8000-000000000002';
begin
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  bank:=public.rim_bank_create('RIM Contract Test Bank','RCTB','Disposable integration fixture');
  if not public.rim_bank_set_status(bank,'active') then raise exception 'bank activation failed'; end if;
  deposit_product:=public.rim_bank_create_deposit_product(
    bank,'30 day test deposit','QTE',1000::bigint,100000::bigint,1000,30,365::smallint,'simple',true,1000
  );
  if not public.rim_bank_set_product_status(deposit_product,'deposit','active') then
    raise exception 'deposit product activation failed';
  end if;
  early_deposit_product:=public.rim_bank_create_deposit_product(
    bank,'1 day no early exit','QTE',1000::bigint,100000::bigint,1000,1,365::smallint,'simple',false,0
  );
  if not public.rim_bank_set_product_status(early_deposit_product,'deposit','active') then
    raise exception 'no-early-exit deposit product activation failed';
  end if;
  zero_interest_product:=public.rim_bank_create_deposit_product(
    bank,'0 percent test deposit','QTE',1000::bigint,100000::bigint,0,30,365::smallint,'simple',true,0
  );
  if not public.rim_bank_set_product_status(zero_interest_product,'deposit','active') then
    raise exception 'zero-interest deposit product activation failed';
  end if;
  loan_product:=public.rim_bank_create_loan_product(
    bank,'3 month test loan','QTE',1000::bigint,100000::bigint,1200,3,'annuity',100,true,50,5000::bigint
  );
  if not public.rim_bank_set_product_status(loan_product,'loan','active') then
    raise exception 'loan product activation failed';
  end if;

  perform set_config('request.jwt.claim.sub',borrower::text,false);
  deposit:=public.rim_bank_open_deposit(deposit_product,8000,'contract-deposit-open-01');
  if deposit->>'status'<>'active' or (deposit->>'contract_id') is null then
    raise exception 'deposit did not open: %',deposit;
  end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if not public.rim_bank_set_product_status(deposit_product,'deposit','paused') then
    raise exception 'deposit product pause failed';
  end if;
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  if (public.rim_bank_open_deposit(deposit_product,8000,'contract-deposit-open-01')->>'replayed')::boolean is distinct from true then
    raise exception 'deposit idempotency replay failed after product pause';
  end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if not public.rim_bank_set_product_status(deposit_product,'deposit','active') then
    raise exception 'deposit product reactivation failed';
  end if;
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  early_deposit:=public.rim_bank_open_deposit(early_deposit_product,1000,'contract-deposit-early-open-01');
  if early_deposit->>'status'<>'active' then
    raise exception 'no-early-exit deposit did not open: %',early_deposit;
  end if;
  if not exists(select 1 from public.rim_bank_my_deposits()
    where contract_id=(deposit->>'contract_id')::uuid and early_withdrawal_allowed=true) then
    raise exception 'borrower deposit list omitted the permitted early-withdrawal term';
  end if;
  if not exists(select 1 from public.rim_bank_my_deposits()
    where contract_id=(early_deposit->>'contract_id')::uuid and early_withdrawal_allowed=false) then
    raise exception 'borrower deposit list omitted the no-early-withdrawal term';
  end if;
  application:=public.rim_bank_apply_for_loan(loan_product,2000,current_date+1,'contract-loan-apply-01');
  if application is null then raise exception 'loan application not created'; end if;

  -- Bank owners may also be customers, but cannot approve their own borrowing.
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  self_application:=public.rim_bank_apply_for_loan(
    loan_product,2000,current_date+1,'contract-loan-self-apply-01'
  );
  begin
    perform public.rim_bank_review_loan_application(
      self_application,'approve','self-review must be rejected','contract-loan-self-review-01'
    );
    raise exception 'bank owner approved their own loan application';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if not public.rim_bank_set_product_status(loan_product,'loan','paused') then
    raise exception 'loan product pause failed';
  end if;
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  if public.rim_bank_apply_for_loan(loan_product,2000,current_date+1,'contract-loan-apply-01')<>application then
    raise exception 'loan application idempotency replay failed after product pause';
  end if;
  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if not public.rim_bank_set_product_status(loan_product,'loan','active') then
    raise exception 'loan product reactivation failed';
  end if;
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  if (select count(*) from public.rim_bank_my_deposits() where contract_id=(deposit->>'contract_id')::uuid)<>1 then
    raise exception 'borrower deposit listing failed';
  end if;
  if (select count(*) from public.rim_bank_my_loan_applications() where application_id=application)<>1 then
    raise exception 'borrower loan application listing failed';
  end if;

  perform set_config('request.jwt.claim.sub',admin_id::text,false);
  if (select count(*) from public.rim_bank_list_loan_applications(bank) where application_id=application)<>1 then
    raise exception 'bank manager application queue failed';
  end if;
  approved:=public.rim_bank_review_loan_application(application,'approve','approved in integration test','contract-loan-approve-01');
  if approved->>'status'<>'approved' or (approved->>'contract_id') is null then
    raise exception 'loan application was not approved/disbursed: %',approved;
  end if;
  if (approved->>'disbursed_minor_units')::bigint<>1980
     or (approved->>'origination_fee_minor_units')::bigint<>20 then
    raise exception 'loan origination fee was not withheld and journaled: %',approved;
  end if;
  if (select balance_minor_units from public.rim_finance_my_accounts() where currency_code='QTE')<>2780 then
    raise exception 'borrower net loan proceeds are incorrect';
  end if;
  if (public.rim_bank_review_loan_application(application,'approve','approved in integration test','contract-loan-approve-01')->>'replayed')::boolean is distinct from true then
    raise exception 'loan approval idempotency failed';
  end if;
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  if (select count(*) from public.rim_bank_my_loans() where contract_id=(approved->>'contract_id')::uuid)<>1 then
    raise exception 'borrower loan listing failed';
  end if;
  if (select count(*) from public.rim_bank_loan_installments((approved->>'contract_id')::uuid))<>3 then
    raise exception 'loan schedule was not persisted';
  end if;
end
$bank_contract_setup$;
reset role;

-- Enforce separation of duties at the table boundary as well as in the RPC.
do $loan_review_separation$
begin
  begin
    update rim_private.bank_loan_applications
    set reviewed_by=applicant_user_id
    where idempotency_key='contract-loan-self-apply-01';
    raise exception 'database accepted self-review of a loan application';
  exception when check_violation then null; end;
end
$loan_review_separation$;

-- A loan application must retain the offer shown to the borrower even if the
-- bank edits its public product before a manager reviews the application.
update rim_private.bank_loan_products
set annual_rate_basis_points=0,term_months=12,repayment_method='equal_principal',
    early_repayment_allowed=false,origination_fee_basis_points=0,late_fee_basis_points=0,
    maximum_late_fee_minor_units=0
where id=(select product_id from rim_private.bank_loan_applications order by created_at desc limit 1);

-- Move only disposable test fixtures into the past to exercise maturity/late-fee paths.
update rim_private.bank_deposit_contracts set opened_at=now()-interval '31 days',maturity_at=now()-interval '1 day'
where product_id=(select id from rim_private.bank_deposit_products where name='30 day test deposit' limit 1);
-- Simulate a one-day contract opened one second before midnight. The calendar
-- date has advanced, but its exact 24-hour maturity instant is still ahead.
update rim_private.bank_deposit_contracts
set opened_at=date_trunc('day',now())-interval '1 second',
    maturity_at=date_trunc('day',now())+interval '1 day'-interval '1 second'
where product_id=(select id from rim_private.bank_deposit_products where name='1 day no early exit' limit 1);
-- Changing the catalogue after a customer has opened a deposit must not alter
-- the customer's accepted rate, term, compounding or early-exit rules.
update rim_private.bank_deposit_products
set annual_rate_basis_points=0,term_days=365,day_count_basis=360,
    compounding='simple',early_withdrawal_allowed=false,
    early_withdrawal_penalty_basis_points=10000
where id=(select id from rim_private.bank_deposit_products where name='30 day test deposit' limit 1);
update rim_private.bank_loan_installments set due_at=current_date-1
where contract_id=(select id from rim_private.bank_loan_contracts order by created_at desc limit 1)
  and sequence=1;

set role authenticated;
do $bank_contract_settlement$
declare
  deposit_id uuid; deposit_product_id uuid; early_deposit_id uuid; zero_deposit_id uuid; zero_product_id uuid; loan_id uuid;
  close_result jsonb; zero_close_result jsonb; zero_deposit_result jsonb; repay_result jsonb; replay jsonb;
  payoff_quote jsonb; payoff_result jsonb; payoff_replay jsonb;
  paid_principal bigint; paid_interest bigint; paid_fee bigint;
  borrower constant uuid:='00000000-0000-4000-8000-000000000002';
begin
  perform set_config('request.jwt.claim.sub',borrower::text,false);
  select contract_id into deposit_id from public.rim_bank_my_deposits()
    where product_name='30 day test deposit' order by opened_at desc limit 1;
  select contract_id into early_deposit_id from public.rim_bank_my_deposits()
    where product_name='1 day no early exit' order by opened_at desc limit 1;
  select contract_id into loan_id from public.rim_bank_my_loans() order by created_at desc limit 1;
  if loan_id is null then raise exception 'borrower loan contract was not discoverable'; end if;
  begin
    perform public.rim_bank_close_deposit(early_deposit_id,'contract-deposit-premature-close-01');
    raise exception using errcode='P0001',message='premature_deposit_close_was_allowed';
  exception when sqlstate '55000' then
    null; -- Expected: a calendar-date boundary must not count as a full 24 hours.
  end;
  if not exists(select 1 from public.rim_bank_my_deposits()
      where contract_id=early_deposit_id and status='active') then
    raise exception 'premature deposit close changed contract state';
  end if;
  close_result:=public.rim_bank_close_deposit(deposit_id,'contract-deposit-close-01');
  if close_result->>'status'<>'closed' or (close_result->>'payout_minor_units')::bigint<=8000 then
    raise exception 'deposit maturity settlement failed: %',close_result;
  end if;
  replay:=public.rim_bank_close_deposit(deposit_id,'contract-deposit-close-01');
  if (replay->>'replayed')::boolean is distinct from true then raise exception 'deposit close replay failed'; end if;
  select product_id into deposit_product_id from public.rim_bank_my_deposits() where contract_id=deposit_id;
  replay:=public.rim_bank_open_deposit(deposit_product_id,8000,'contract-deposit-open-01');
  if replay->>'status'<>'closed' or (replay->>'replayed')::boolean is distinct from true then
    raise exception 'deposit opening replay did not return the current closed contract state: %',replay;
  end if;
  select p.product_id into zero_product_id
  from public.rim_bank_my_deposits() d
  cross join lateral public.rim_bank_list_deposit_products(d.bank_id) p
  where d.product_name='30 day test deposit' and p.product_name='0 percent test deposit'
  limit 1;
  if zero_product_id is null then raise exception 'zero-interest product was not discoverable'; end if;
  zero_deposit_result:=public.rim_bank_open_deposit(
    zero_product_id,1000,'contract-deposit-zero-open-01'
  );
  zero_deposit_id:=(zero_deposit_result->>'contract_id')::uuid;
  zero_close_result:=public.rim_bank_close_deposit(zero_deposit_id,'contract-deposit-zero-close-01');
  if zero_close_result->>'status'<>'closed'
     or (zero_close_result->>'payout_minor_units')::bigint<>1000 then
    raise exception 'zero-interest deposit failed to settle: %',zero_close_result;
  end if;
  repay_result:=public.rim_bank_repay_loan(loan_id,100,'contract-loan-repay-01');
  if repay_result->>'status'<>'posted' or (repay_result->>'replayed')::boolean is distinct from false then
    raise exception 'loan installment repayment failed: %',repay_result;
  end if;
  replay:=public.rim_bank_repay_loan(loan_id,100,'contract-loan-repay-01');
  if (replay->>'replayed')::boolean is distinct from true then raise exception 'loan repayment idempotency failed'; end if;
  paid_principal:=(repay_result->>'principal_paid_minor_units')::bigint;
  paid_interest:=(repay_result->>'interest_paid_minor_units')::bigint;
  paid_fee:=(repay_result->>'late_fee_paid_minor_units')::bigint;
  if paid_principal+paid_interest+paid_fee<>100 then raise exception 'loan repayment allocation does not reconcile'; end if;
  if paid_fee<=0 then raise exception 'loan repayment did not use the late-fee terms accepted in the application'; end if;
  if not exists(select 1 from public.rim_bank_my_loans() where contract_id=loan_id and outstanding_principal_minor_units<2000) then
    raise exception 'loan outstanding principal was not reduced';
  end if;
  if not exists(select 1 from public.rim_bank_my_deposits() where contract_id=deposit_id and status='closed') then
    raise exception 'closed deposit is not reflected in borrower view';
  end if;

  -- Early payoff settles principal plus interest and fees already due, while
  -- waiving all future scheduled interest. The borrower has sufficient funds.
  payoff_quote:=public.rim_bank_loan_payoff_quote(loan_id);
  if (payoff_quote->>'early_repayment_allowed')::boolean is distinct from true then
    raise exception 'loan contract did not preserve the accepted early repayment permission';
  end if;
  if (payoff_quote->>'payoff_total_minor_units')::bigint <>
       (payoff_quote->>'outstanding_principal_minor_units')::bigint+
       (payoff_quote->>'interest_due_minor_units')::bigint+
       (payoff_quote->>'late_fee_due_minor_units')::bigint then
      raise exception 'payoff quote components do not reconcile: %',payoff_quote;
    end if;
  if (payoff_quote->>'future_interest_waived_minor_units')::bigint<=0 then
    raise exception 'early payoff did not waive future scheduled interest: %',payoff_quote;
    end if;
  payoff_result:=public.rim_bank_payoff_loan(loan_id,'contract-loan-payoff-01');
  if payoff_result->>'status'<>'paid'
       or (payoff_result->>'replayed')::boolean is distinct from false
       or (payoff_result->>'payoff_total_minor_units')::bigint <>
          (payoff_quote->>'payoff_total_minor_units')::bigint then
      raise exception 'early loan payoff failed or differed from quote: %, %',payoff_quote,payoff_result;
    end if;
  payoff_replay:=public.rim_bank_payoff_loan(loan_id,'contract-loan-payoff-01');
  if (payoff_replay->>'replayed')::boolean is distinct from true then
      raise exception 'early loan payoff idempotency replay failed';
    end if;
  if not exists(select 1 from public.rim_bank_my_loans()
      where contract_id=loan_id and loan_status='paid' and outstanding_principal_minor_units=0) then
      raise exception 'early payoff did not close the loan contract';
    end if;
  if exists(select 1 from public.rim_bank_loan_installments(loan_id) where installment_status<>'paid') then
      raise exception 'early payoff left an installment open';
  end if;
  if (select coalesce(sum(interest_waived_minor_units),0) from public.rim_bank_loan_installments(loan_id))
       <> (payoff_result->>'future_interest_waived_minor_units')::bigint then
    raise exception 'installment interest waivers do not reconcile to payoff audit result';
  end if;
end
$bank_contract_settlement$;
reset role;

do $bank_contract_acl$
begin
  if has_table_privilege('authenticated','rim_private.bank_deposit_contracts','select')
     or has_table_privilege('authenticated','rim_private.bank_loan_applications','select')
     or has_table_privilege('anon','rim_private.bank_loan_contracts','select') then
    raise exception 'bank contract tables are directly exposed';
  end if;
  if has_function_privilege('anon','public.rim_bank_open_deposit(uuid,bigint,text)','execute')
     or has_function_privilege('anon','public.rim_bank_review_loan_application(uuid,text,text,text)','execute')
     or has_function_privilege('anon','public.rim_bank_loan_payoff_quote(uuid)','execute')
     or has_function_privilege('anon','public.rim_bank_payoff_loan(uuid,text)','execute') then
    raise exception 'anonymous bank contract RPC execution is allowed';
  end if;
  if not has_function_privilege('authenticated','public.rim_bank_open_deposit(uuid,bigint,text)','execute')
     or not has_function_privilege('authenticated','public.rim_bank_repay_loan(uuid,bigint,text)','execute')
     or not has_function_privilege('authenticated','public.rim_bank_loan_payoff_quote(uuid)','execute')
     or not has_function_privilege('authenticated','public.rim_bank_payoff_loan(uuid,text)','execute') then
    raise exception 'authenticated bank contract RPC grants are missing';
  end if;
end
$bank_contract_acl$;

do $bank_contract_journal$
begin
  if exists (
    select t.id
    from rim_private.financial_transactions t
    join rim_private.financial_entries e on e.transaction_id=t.id
    where t.description in ('Bank deposit opened','Bank deposit closed','Bank loan disbursement','Bank loan installment repayment','Bank loan early payoff')
    group by t.id,e.currency_code
    having sum(e.amount_minor_units) filter(where e.side='debit')
      <> sum(e.amount_minor_units) filter(where e.side='credit')
  ) then raise exception 'bank contract journal is not balanced'; end if;
end
$bank_contract_journal$;

select 'RIM bank deposit and loan contract integration passed' as result;
