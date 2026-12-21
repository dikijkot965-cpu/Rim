\set ON_ERROR_STOP on
\i supabase/migrations/20261213044742_rim_financial_cash_requests_v1.sql
insert into rim_private.financial_currencies(currency_code,name,symbol,fraction_digits,status,allow_transfers,allow_trading,max_supply_minor_units,issuer_user_id)
values('LUN','Римская Луна','ℒ',2,'active',true,false,1000000000,'00000000-0000-4000-8000-000000000001');
insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
values
  ('central_bank','00000000-0000-4000-8000-000000000001','LUN','asset'),
  ('user','00000000-0000-4000-8000-000000000002','LUN','liability');
create temporary table expected_luna_account_ids on commit preserve rows as
select id from rim_private.financial_accounts where currency_code='LUN';
\i supabase/archive/unapplied/20261215120000_rim_luna_currency_code_normalization.sql

do $luna_code_normalization$
begin
  if (select count(*) from expected_luna_account_ids)<>2 then
    raise exception 'legacy LUN account fixture was not created';
  end if;
  if (select count(*) from expected_luna_account_ids e join rim_private.financial_accounts a on a.id=e.id and a.currency_code='LUNA')<>2 then
    raise exception 'LUNA normalization did not preserve account UUIDs';
  end if;
  if exists(select 1 from rim_private.financial_accounts where currency_code='LUN') then
    raise exception 'legacy LUN accounts remain after normalization';
  end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code='LUNA' and status='active' and name='Римская Луна') then
    raise exception 'active LUNA catalogue entry was not created';
  end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code='LUN' and status='retired' and not allow_transfers and not allow_trading) then
    raise exception 'legacy LUN was not retired safely';
  end if;
end
$luna_code_normalization$;
\i supabase/archive/unapplied/20261215120000_rim_luna_currency_code_normalization.sql
\i supabase/archive/unapplied/20261216110000_rim_user_owned_currencies_v1.sql

do $platform_quote_currency$
begin
  if not exists(select 1 from rim_private.financial_currencies where currency_code='LUNA' and allow_trading=true) then
    raise exception 'platform LUNA quote currency was not enabled';
  end if;
end
$platform_quote_currency$;

-- LUNA is the platform quote unit enabled by the staged migration.

set role authenticated;
do $owner_currency_lifecycle$
declare
  created_code text; first_issue jsonb; replay jsonb; second_issue jsonb;
  issuer constant uuid:='00000000-0000-4000-8000-000000000002';
  recipient constant uuid:='00000000-0000-4000-8000-000000000003';
  v_market_id uuid;
  wallet record;
begin
  perform set_config('request.jwt.claim.sub',issuer::text,false);
  begin
    perform public.rim_finance_create_my_currency('LUNA','Private LUNA','ℒ',2::smallint,null::bigint);
    raise exception 'platform LUNA was accepted as a private currency';
  exception when invalid_parameter_value then null; end;
  created_code:=public.rim_finance_create_my_currency('USR2','Private Unit Two','U2',3::smallint,50000::bigint);
  if created_code<>'USR2' then raise exception 'user currency code not returned'; end if;
  first_issue:=public.rim_finance_issue_my_currency(issuer,'USR2',10000,'user-currency-issue-01');
  if first_issue->>'status'<>'posted' or (first_issue->>'replayed')::boolean then
    raise exception 'issuer self-allocation failed: %',first_issue;
  end if;
  replay:=public.rim_finance_issue_my_currency(issuer,'USR2',10000,'user-currency-issue-01');
  if (replay->>'replayed')::boolean is distinct from true then raise exception 'issuance idempotency failed'; end if;
  begin
    perform public.rim_finance_issue_my_currency(issuer,'USR2',10001,'user-currency-issue-01');
    raise exception 'issuance idempotency key accepted a different payload';
  exception when invalid_parameter_value then null; end;
  second_issue:=public.rim_finance_issue_my_currency(recipient,'USR2',40000,'user-currency-issue-02');
  if second_issue->>'status'<>'posted' then raise exception 'recipient issuance failed'; end if;
  select * into wallet from public.rim_finance_my_accounts() where currency_code='USR2';
  if wallet.balance_minor_units<>10000 then raise exception 'issuer wallet balance incorrect'; end if;
  if (select count(*) from public.rim_finance_my_issued_currencies()
      where currency_code='USR2' and fraction_digits=3 and total_supply_minor_units=50000)<>1 then
    raise exception 'issuer-owned currency catalogue incorrect';
  end if;
  perform set_config('request.jwt.claim.sub',recipient::text,false);
  begin
    perform public.rim_finance_issue_my_currency(recipient,'USR2',1,'non-owner-issue-0001');
    raise exception 'non-issuer was allowed to issue';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',issuer::text,false);
  begin
    perform public.rim_finance_issue_my_currency(issuer,'USR2',1,'user-currency-over-cap');
    raise exception 'currency supply cap was bypassed';
  exception when check_violation then null; end;
  if (public.rim_finance_issue_my_currency(issuer,'USR2',10000,'user-currency-issue-01')->>'replayed')::boolean is distinct from true then
    raise exception 'idempotent replay failed after cap reached';
  end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
  begin
    perform public.rim_finance_issue_to_user(recipient,'USR2',1,'admin-issue-owner-0001');
    raise exception 'admin bypassed the currency owner issuance path';
  exception when object_not_in_prerequisite_state then null; end;
  perform set_config('request.jwt.claim.sub',issuer::text,false);
  v_market_id:=public.rim_exchange_create_market('USR2','LUNA');
  if not exists(select 1 from public.rim_exchange_list_markets() m where m.market_id=v_market_id and m.base_currency_code='USR2' and m.quote_currency_code='LUNA') then
    raise exception 'issuer could not list their own currency';
  end if;
end
$owner_currency_lifecycle$;

do $non_owner_market_and_issuer_guards$
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
  begin
    perform public.rim_finance_issue_my_currency('00000000-0000-4000-8000-000000000003','USR2',1,'non-owner-issue-0001');
    raise exception 'non-owner issued another currency';
  exception when insufficient_privilege then null; end;
  begin
    perform public.rim_exchange_create_market('USR2','TST');
    raise exception 'non-owner listed another issuer currency';
  exception when insufficient_privilege then null; end;
end
$non_owner_market_and_issuer_guards$;
reset role;

do $owner_currency_acl_and_integrity$
begin
  if (select count(*) from rim_private.financial_entries e
      join rim_private.financial_transactions t on t.id=e.transaction_id
      where t.idempotency_key in ('user-currency-issue-01','user-currency-issue-02'))<>4 then
    raise exception 'owner issuance did not create two balanced ledger pairs';
  end if;
  if has_function_privilege('anon','public.rim_finance_create_my_currency(text,text,text,smallint,bigint)','execute')
     or has_function_privilege('anon','public.rim_finance_issue_my_currency(uuid,text,bigint,text)','execute')
     or has_function_privilege('anon','public.rim_exchange_create_market(text,text)','execute') then
    raise exception 'anonymous owner currency RPC execution is allowed';
  end if;
  if not has_function_privilege('authenticated','public.rim_finance_create_my_currency(text,text,text,smallint,bigint)','execute')
     or not has_function_privilege('authenticated','public.rim_finance_issue_my_currency(uuid,text,bigint,text)','execute')
     or not has_function_privilege('authenticated','public.rim_exchange_create_market(text,text)','execute') then
    raise exception 'authenticated owner currency RPC grants are missing';
  end if;
  if (select count(*) from rim_private.financial_accounts
      where owner_type='issuer' and owner_id='00000000-0000-4000-8000-000000000002'
        and currency_code='USR2' and account_type='asset')<>1 then
    raise exception 'private currency issuer account is not correctly classified';
  end if;
  if exists(select 1 from rim_private.financial_accounts
      where owner_type='central_bank' and owner_id='00000000-0000-4000-8000-000000000002'
        and currency_code='USR2') then
    raise exception 'private issuer was incorrectly classified as central bank';
  end if;
end
$owner_currency_acl_and_integrity$;

select 'RIM owner-issued currency lifecycle PostgreSQL 17 integration passed' as result;
