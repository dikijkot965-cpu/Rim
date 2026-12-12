\set ON_ERROR_STOP on
\i supabase/staged/user-currencies-v1.sql

set role authenticated;
do $user_currency_lifecycle$
declare
  created_code text; first_issue jsonb; second_issue jsonb; replay jsonb;
  issuer constant uuid:='00000000-0000-4000-8000-000000000002';
  recipient constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',issuer::text,false);
  created_code:=public.rim_finance_create_my_currency('USR2','Private Unit Two','U2',3::smallint,50000::bigint);
  if created_code<>'USR2' then raise exception 'user currency code not returned'; end if;
  first_issue:=public.rim_finance_issue_my_currency(issuer,'USR2',10000,'user-currency-issue-01');
  if first_issue->>'status'<>'posted' or (first_issue->>'replayed')::boolean then
    raise exception 'issuer self-allocation failed: %',first_issue;
  end if;
  replay:=public.rim_finance_issue_my_currency(issuer,'USR2',10000,'user-currency-issue-01');
  if (replay->>'replayed')::boolean is distinct from true then
    raise exception 'user currency issuance idempotency failed';
  end if;
  second_issue:=public.rim_finance_issue_my_currency(recipient,'USR2',40000,'user-currency-issue-02');
  if second_issue->>'status'<>'posted' then raise exception 'recipient issuance failed'; end if;
  if (select count(*) from public.rim_finance_my_issued_currencies() where currency_code='USR2' and fraction_digits=3 and total_supply_minor_units=50000)<>1 then
    raise exception 'issuer-owned currency catalogue is incorrect';
  end if;
  if (select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2')<>10000 then
    raise exception 'issuer wallet balance is incorrect';
  end if;
  begin
    perform public.rim_finance_issue_my_currency(recipient,'USR2',1,'user-currency-over-cap');
    raise exception 'currency supply cap was bypassed';
  exception when check_violation then null;
  end;
  if (public.rim_finance_issue_my_currency(issuer,'USR2',10000,'user-currency-issue-01')->>'replayed')::boolean is distinct from true then
    raise exception 'idempotent replay failed after supply reached cap';
  end if;
end
$user_currency_lifecycle$;

do $non_issuer_cannot_issue$
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
  begin
    perform public.rim_finance_issue_my_currency(
      '00000000-0000-4000-8000-000000000003','USR2',1,'non-issuer-attempt-01'
    );
    raise exception 'non-issuer was allowed to issue another user''s currency';
  exception when insufficient_privilege then null;
  end;
end
$non_issuer_cannot_issue$;
reset role;

do $issuer_account_classification$
begin
  if (select count(*) from rim_private.financial_accounts
      where owner_type='issuer' and owner_id='00000000-0000-4000-8000-000000000002'
        and currency_code='USR2' and account_type='asset')<>1 then
    raise exception 'private currency issuer account is not classified as issuer';
  end if;
  if exists(select 1 from rim_private.financial_accounts
      where owner_type='central_bank' and owner_id='00000000-0000-4000-8000-000000000002'
        and currency_code='USR2') then
    raise exception 'private currency issuer was incorrectly classified as central bank';
  end if;
end
$issuer_account_classification$;

do $user_currency_acl$
begin
  if has_function_privilege('anon','public.rim_finance_create_my_currency(text,text,text,smallint,bigint)','execute')
     or has_function_privilege('anon','public.rim_finance_issue_my_currency(uuid,text,bigint,text)','execute') then
    raise exception 'anonymous user currency RPC execution is allowed';
  end if;
  if not has_function_privilege('authenticated','public.rim_finance_create_my_currency(text,text,text,smallint,bigint)','execute')
     or not has_function_privilege('authenticated','public.rim_finance_issue_my_currency(uuid,text,bigint,text)','execute') then
    raise exception 'authenticated user currency RPC grants are missing';
  end if;
end
$user_currency_acl$;

select 'RIM issuer-owned virtual currency integration passed' as result;
