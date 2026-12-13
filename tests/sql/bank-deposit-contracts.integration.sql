\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 only. Never run this fixture against production.
do $roles$
begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end
$roles$;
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
\i supabase/migrations/20261209043314_rim_exchange_v1.sql
\i supabase/migrations/20261209063034_rim_banking_directory_v1.sql
\i supabase/archive/unapplied/20261213150000_rim_bank_deposit_contracts_v1.sql

set role authenticated;
do $deposit$
declare
  bank_id uuid;
  product_id uuid;
  v_contract_id uuid;
  v_replay_id uuid;
  result jsonb;
  wallet record;
  tx uuid;
  debit_total numeric;
  credit_total numeric;
  u1 constant uuid:='00000000-0000-4000-8000-000000000001';
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',u1::text,false);
  perform public.rim_finance_create_currency('TST','RIM Deposit Test','T',2::smallint,1000000::bigint);
  perform public.rim_finance_create_currency('RUB','Russian Ruble Test','₽',2::smallint,null);
  perform public.rim_finance_issue_to_user(u3,'TST',50000,'deposit-fixture-funds-01');

  perform set_config('request.jwt.claim.sub',u2::text,false);
  bank_id:=public.rim_bank_create('RIM Deposit Test Bank','RDTB','Deposit ledger integration fixture');

  perform set_config('request.jwt.claim.sub',u1::text,false);
  perform public.rim_bank_set_status(bank_id,'active');

  perform set_config('request.jwt.claim.sub',u2::text,false);
  product_id:=public.rim_bank_create_deposit_product(
    bank_id,'Ten day test deposit','TST',5000,50000,3650,10,365::smallint,'simple',true,1000
  );
  perform public.rim_bank_set_product_status(product_id,'deposit','active');

  begin
    perform public.rim_bank_create_deposit_product(
      bank_id,'RUB must remain external','RUB',100,10000,500,30,365::smallint,'simple',false,0
    );
    raise exception 'RUB deposit product bypassed external settlement guard';
  exception when check_violation then null; end;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  v_contract_id:=public.rim_bank_open_deposit(product_id,10000,'open-deposit-fixture-01');
  v_replay_id:=public.rim_bank_open_deposit(product_id,10000,'open-deposit-fixture-01');
  if v_replay_id is distinct from v_contract_id then raise exception 'deposit open idempotency failed'; end if;

  select * into wallet from public.rim_finance_my_accounts() where currency_code='TST';
  if wallet.balance_minor_units<>40000 then
    raise exception 'deposit principal was not debited from wallet: %',wallet.balance_minor_units;
  end if;

  if not exists(select 1 from public.rim_bank_my_deposits(10) where contract_id=v_contract_id and contract_status='active') then
    raise exception 'customer deposit history missing own contract';
  end if;

  perform set_config('request.jwt.claim.sub',u2::text,false);
  begin
    perform public.rim_bank_close_deposit(v_contract_id,'unauthorized-close-01');
    raise exception 'non-owner closed customer deposit';
  exception when no_data_found then null; end;

end
$deposit$;
reset role;

update rim_private.bank_deposit_contracts
set opened_at=clock_timestamp()-interval '11 days 1 minute',
    maturity_at=clock_timestamp()-interval '1 second'
where customer_user_id='00000000-0000-4000-8000-000000000003'
  and status='active';

select set_config('test.deposit_contract_id',id::text,false)
from rim_private.bank_deposit_contracts
where customer_user_id='00000000-0000-4000-8000-000000000003' and status='active';

set role authenticated;
do $close_deposit$
declare
  result jsonb;
  wallet record;
  tx uuid;
  debit_total numeric;
  credit_total numeric;
  contract_id uuid;
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',u3::text,false);
  contract_id:=current_setting('test.deposit_contract_id')::uuid;
  result:=public.rim_bank_close_deposit(contract_id,'close-deposit-fixture-01');
  if result->>'status'<>'posted' or (result->>'credited_minor_units')::bigint<>10100 then
    raise exception 'deposit maturity payout incorrect: %',result;
  end if;
  result:=public.rim_bank_close_deposit(contract_id,'close-deposit-fixture-01');
  if (result->>'replayed')::boolean is distinct from true then raise exception 'deposit close idempotency failed'; end if;

  select * into wallet from public.rim_finance_my_accounts() where currency_code='TST';
  if wallet.balance_minor_units<>50100 then
    raise exception 'deposit principal and interest were not credited: %',wallet.balance_minor_units;
  end if;

  perform set_config('test.close_transaction_id',result->>'transaction_id',false);
end
$close_deposit$;
reset role;

do $ledger_audit$
declare
  contract_id uuid:=current_setting('test.deposit_contract_id')::uuid;
  tx uuid:=current_setting('test.close_transaction_id')::uuid;
  debit_total numeric;
  credit_total numeric;
begin
  select coalesce(sum(amount_minor_units) filter(where side='debit'),0),
         coalesce(sum(amount_minor_units) filter(where side='credit'),0)
  into debit_total,credit_total
  from rim_private.financial_entries where transaction_id=tx;
  if debit_total<>credit_total then
    raise exception 'deposit close journal is not balanced: %, %',debit_total,credit_total;
  end if;
  if (select count(*) from rim_private.bank_audit_events where subject_id=contract_id and action in ('deposit.opened','deposit.closed'))<>2 then
    raise exception 'deposit lifecycle audit events missing';
  end if;
end
$ledger_audit$;

do $acl$
begin
  if has_table_privilege('authenticated','rim_private.bank_deposit_contracts','select')
     or has_table_privilege('anon','rim_private.bank_deposit_contracts','select')
     or has_schema_privilege('authenticated','rim_private','usage') then
    raise exception 'bank deposit contract table is directly exposed';
  end if;
  if not has_function_privilege('authenticated','public.rim_bank_open_deposit(uuid,bigint,text)','execute')
     or has_function_privilege('anon','public.rim_bank_open_deposit(uuid,bigint,text)','execute')
     or not has_function_privilege('authenticated','public.rim_bank_close_deposit(uuid,text)','execute')
     or has_function_privilege('anon','public.rim_bank_close_deposit(uuid,text)','execute') then
    raise exception 'bank deposit RPC grants are incorrect';
  end if;
end
$acl$;
select 'RIM bank deposit PostgreSQL 17 integration passed' as result;
