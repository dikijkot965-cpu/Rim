\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 only. Never run this fixture against production.
do $roles$
begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end
$roles$;
alter role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.app_user_roles(user_id uuid references auth.users(id),role text not null,primary key(user_id,role));
insert into auth.users values
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003');
insert into public.app_user_roles values ('00000000-0000-4000-8000-000000000001','admin');

\i supabase/migrations/20261209024610_rim_financial_core_v1.sql
\i supabase/migrations/20261209063034_rim_banking_directory_v1.sql
\i supabase/archive/unapplied/20261213150000_rim_bank_deposit_contracts_v1.sql
\i supabase/archive/unapplied/20261213170000_rim_bank_loan_contracts_v1.sql

set role authenticated;
do $originate$
declare
  bank_id uuid;
  product_id uuid;
  v_contract_id uuid;
  v_first_due_date date;
  replay_id uuid;
  user_balance record;
  schedule_count bigint;
  principal_sum numeric;
  u1 constant uuid:='00000000-0000-4000-8000-000000000001';
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',u1::text,false);
  perform public.rim_finance_create_currency('TST','RIM Loan Test','T',2::smallint,1000000::bigint);
  perform public.rim_finance_create_currency('RUB','Russian Ruble Test','₽',2::smallint,null);
  perform public.rim_finance_issue_to_user(u3,'TST',100000,'loan-fixture-funds-01');

  perform set_config('request.jwt.claim.sub',u2::text,false);
  bank_id:=public.rim_bank_create('RIM Loan Test Bank','RLTB','Loan ledger integration fixture');

  perform set_config('request.jwt.claim.sub',u1::text,false);
  perform public.rim_bank_set_status(bank_id,'active');

  perform set_config('request.jwt.claim.sub',u2::text,false);
  product_id:=public.rim_bank_create_loan_product(
    bank_id,'Two month test loan','TST',5000,50000,1200,2,'annuity',100,false,500,5000
  );
  perform public.rim_bank_set_product_status(product_id,'loan','active');

  begin
    perform public.rim_bank_create_loan_product(
      bank_id,'Unsupported early repayment','TST',100,10000,500,12,'annuity',0,true,0,0
    );
    raise exception 'loan product advertised unsupported early repayment';
  exception when check_violation then null; end;

  begin
    perform public.rim_bank_create_loan_product(
      bank_id,'RUB must remain external','RUB',100,10000,500,12,'annuity',0,false,0,0
    );
    raise exception 'RUB loan product bypassed external settlement guard';
  exception when check_violation then null; end;

  begin
    perform public.rim_bank_create_loan_product(
      bank_id,'No net loan proceeds','TST',1000,10000,500,12,'annuity',10000,false,0,0
    );
    raise exception 'loan product with 100 percent origination fee was accepted';
  exception when check_violation then null; end;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  perform set_config('TimeZone','Etc/GMT+12',false);
  v_first_due_date:=current_date;
  v_contract_id:=public.rim_bank_open_loan(product_id,10000,v_first_due_date,'open-loan-fixture-01');
  replay_id:=public.rim_bank_open_loan(product_id,10000,v_first_due_date,'open-loan-fixture-01');
  -- Shift the test session calendar forward by one day; do not mutate immutable contract dates.
  perform set_config('TimeZone','Etc/GMT-14',false);
  if replay_id is distinct from v_contract_id then raise exception 'loan opening idempotency failed'; end if;
  if not exists(select 1 from public.rim_bank_loan_schedule(v_contract_id)
    where installment_number=1 and due_date=v_first_due_date) then
    raise exception 'loan schedule did not preserve the agreed first payment date';
  end if;
  if not exists(select 1 from public.rim_bank_loan_schedule(v_contract_id)
    where installment_number=1 and installment_status='overdue') then
    raise exception 'loan schedule did not derive overdue status from the due date';
  end if;

  select * into user_balance from public.rim_finance_my_accounts() where currency_code='TST';
  if user_balance.balance_minor_units<>109900 then
    raise exception 'loan net disbursement incorrect: %',user_balance.balance_minor_units;
  end if;

  select count(*),sum(principal_due_minor_units) into schedule_count,principal_sum
  from public.rim_bank_loan_schedule(v_contract_id);
  if schedule_count<>2 or principal_sum<>10000 then
    raise exception 'loan amortization schedule does not reconcile: count %, principal %',schedule_count,principal_sum;
  end if;

  if not exists(select 1 from public.rim_bank_my_loans(10) as loan_row where loan_row.contract_id=v_contract_id and loan_row.contract_status='active') then
    raise exception 'borrower loan history missing own contract';
  end if;

  -- Verify the equal-principal model rounds installment principal upward and reconciles the final remainder.
  declare
    v_equal_product uuid;
    v_equal_contract uuid;
    v_first bigint;
    v_second bigint;
    v_last bigint;
  begin
    perform set_config('request.jwt.claim.sub',u2::text,false);
    v_equal_product:=public.rim_bank_create_loan_product(
      bank_id,'Three month equal principal','TST',1000,50000,0,3,'equal_principal',0,false,0,0
    );
    perform public.rim_bank_set_product_status(v_equal_product,'loan','active');
    perform set_config('request.jwt.claim.sub',u3::text,false);
    v_equal_contract:=public.rim_bank_open_loan(v_equal_product,10001,current_date,'open-equal-loan-fixture-01');
    select principal_due_minor_units into v_first from public.rim_bank_loan_schedule(v_equal_contract) where installment_number=1;
    select principal_due_minor_units into v_second from public.rim_bank_loan_schedule(v_equal_contract) where installment_number=2;
    select principal_due_minor_units into v_last from public.rim_bank_loan_schedule(v_equal_contract) where installment_number=3;
    if v_first<>3334 or v_second<>3334 or v_last<>3333 then
      raise exception 'equal-principal rounding does not match expected minor units: %, %, %',v_first,v_second,v_last;
    end if;
  end;

  perform set_config('test.loan_contract_id',v_contract_id::text,false);
end
$originate$;
reset role;

set role service_role;
do $immutable_contracts$
declare
  v_contract_id uuid:=current_setting('test.loan_contract_id')::uuid;
begin
  begin
    update rim_private.bank_loan_contracts
    set annual_rate_basis_points=annual_rate_basis_points+1
    where id=v_contract_id;
    raise exception 'service role rewrote immutable loan contract terms';
  exception when object_not_in_prerequisite_state then null; end;

  begin
    update rim_private.bank_loan_installments
    set principal_due_minor_units=principal_due_minor_units+1
    where contract_id=v_contract_id and installment_number=1;
    raise exception 'service role rewrote immutable loan schedule terms';
  exception when object_not_in_prerequisite_state then null; end;
end
$immutable_contracts$;
reset role;

select set_config('test.loan_principal_due',principal_due_minor_units::text,false),
       set_config('test.loan_interest_due',interest_due_minor_units::text,false),
       set_config('test.loan_late_fee',rim_private.round_half_even(
         (principal_due_minor_units+interest_due_minor_units)::numeric*500/10000
       )::text,false),
       set_config('test.loan_due_amount',(
         principal_due_minor_units+interest_due_minor_units+
         rim_private.round_half_even((principal_due_minor_units+interest_due_minor_units)::numeric*500/10000)
       )::text,false)
from rim_private.bank_loan_installments
where contract_id=current_setting('test.loan_contract_id')::uuid and installment_number=1;

set role authenticated;
do $repayment$
declare
  v_contract_id uuid:=current_setting('test.loan_contract_id')::uuid;
  due_amount bigint:=current_setting('test.loan_due_amount')::bigint;
  result jsonb;
  replay jsonb;
  balance record;
  principal_due bigint:=current_setting('test.loan_principal_due')::bigint;
  interest_due bigint:=current_setting('test.loan_interest_due')::bigint;
  late_fee bigint:=current_setting('test.loan_late_fee')::bigint;
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',u2::text,false);
  begin
    perform * from public.rim_bank_loan_schedule(v_contract_id);
    raise exception 'non-owner read borrower loan schedule';
  exception when no_data_found then null; end;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  result:=public.rim_bank_repay_loan(v_contract_id,due_amount,'loan-repay-fixture-01');
  if result->>'status'<>'posted'
     or (result->>'principal_paid_minor_units')::bigint<>principal_due
     or (result->>'interest_paid_minor_units')::bigint<>interest_due
     or (result->>'late_fee_paid_minor_units')::bigint<>late_fee then
    raise exception 'loan repayment allocation incorrect: %',result;
  end if;
  replay:=public.rim_bank_repay_loan(v_contract_id,due_amount,'loan-repay-fixture-01');
  if (replay->>'replayed')::boolean is distinct from true then
    raise exception 'loan repayment idempotency failed';
  end if;

  select * into balance from public.rim_finance_my_accounts() where currency_code='TST';
  if balance.balance_minor_units<>119901-due_amount then
    raise exception 'loan repayment wallet debit incorrect: %',balance.balance_minor_units;
  end if;
  if not exists(select 1 from public.rim_bank_loan_schedule(v_contract_id)
    where installment_number=1 and installment_status='paid') then
    raise exception 'loan installment was not marked paid';
  end if;
end
$repayment$;
reset role;

do $ledger_audit$
declare
  contract_id uuid:=current_setting('test.loan_contract_id')::uuid;
  tx uuid;
  debit_total numeric;
  credit_total numeric;
begin
  select last_payment_transaction_id into tx
  from rim_private.bank_loan_contracts where id=contract_id;
  select coalesce(sum(amount_minor_units) filter(where side='debit'),0),
         coalesce(sum(amount_minor_units) filter(where side='credit'),0)
  into debit_total,credit_total
  from rim_private.financial_entries where transaction_id=tx;
  if debit_total<>credit_total then
    raise exception 'loan repayment journal is not balanced: %, %',debit_total,credit_total;
  end if;
  if (select count(*) from rim_private.bank_audit_events
      where subject_id=contract_id and action in ('loan.opened','loan.repaid'))<>2 then
    raise exception 'loan lifecycle audit events missing';
  end if;
end
$ledger_audit$;

do $acl$
begin
  if has_table_privilege('authenticated','rim_private.bank_loan_contracts','select')
     or has_table_privilege('anon','rim_private.bank_loan_installments','select')
     or has_schema_privilege('authenticated','rim_private','usage') then
    raise exception 'bank loan private tables are directly exposed';
  end if;
  if not has_function_privilege('authenticated','public.rim_bank_open_loan(uuid,bigint,date,text)','execute')
     or has_function_privilege('anon','public.rim_bank_open_loan(uuid,bigint,date,text)','execute')
     or not has_function_privilege('authenticated','public.rim_bank_repay_loan(uuid,bigint,text)','execute')
     or has_function_privilege('anon','public.rim_bank_repay_loan(uuid,bigint,text)','execute') then
    raise exception 'bank loan RPC grants are incorrect';
  end if;
end
$acl$;
select 'RIM bank loan PostgreSQL 17 integration passed' as result;
