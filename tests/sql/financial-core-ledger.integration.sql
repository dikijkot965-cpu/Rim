\set ON_ERROR_STOP on
-- Disposable PostgreSQL 17 integration database only. Never run on production.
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
\i supabase/staged/financial-core-v1.sql

set role authenticated;
do $test$
declare r jsonb; h uuid; expiry timestamptz:=now()+interval '10 minutes'; a record; history_count bigint; history_net bigint; history_limit_count bigint;
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
  perform public.rim_finance_create_currency('TST','RIM Test Credits','T',2::smallint,15000::bigint);
  r:=public.rim_finance_issue_to_user(u2,'TST',10000,'issue-test-0001');
  r:=public.rim_finance_issue_to_user(u2,'TST',10000,'issue-test-0001');
  if (r->>'replayed')::boolean is distinct from true then raise exception 'issuance idempotency failed'; end if;
  begin
    perform public.rim_finance_issue_to_user('00000000-0000-4000-8000-000000000099','TST',1,'issue-missing-0001');
    raise exception 'missing recipient accepted';
  exception when no_data_found then null; end;
  begin
    perform public.rim_finance_issue_to_user(u3,'TST',6000,'issue-cap-test-01');
    raise exception 'supply cap not enforced';
  exception when check_violation then null; end;

  perform set_config('request.jwt.claim.sub',u2::text,false);
  r:=public.rim_finance_transfer(u3,'TST',2000,'transfer-test-0001');
  r:=public.rim_finance_transfer(u3,'TST',2000,'transfer-test-0001');
  if (r->>'replayed')::boolean is distinct from true then raise exception 'transfer idempotency failed'; end if;
  begin
    perform public.rim_finance_transfer(u3,'TST',2001,'transfer-test-0001');
    raise exception 'idempotency payload mismatch accepted';
  exception when invalid_parameter_value then null; end;
  h:=public.rim_finance_create_hold('TST',1000,'hold-test-0001',expiry);
  if public.rim_finance_create_hold('TST',1000,'hold-test-0001',expiry) is distinct from h then raise exception 'hold retry failed'; end if;
  begin
    perform public.rim_finance_transfer(u3,'TST',7001,'transfer-over-reserve-01');
    raise exception 'reserved funds were spent';
  exception when check_violation then null; end;
  select * into a from public.rim_finance_my_accounts() where currency_code='TST';
  if a.balance_minor_units<>8000 or a.reserved_minor_units<>1000 or a.available_minor_units<>7000 then raise exception 'incorrect wallet snapshot'; end if;
  if not public.rim_finance_release_my_hold(h) then raise exception 'hold release failed'; end if;
  perform public.rim_finance_transfer(u3,'TST',3000,'transfer-test-0002');
  select * into a from public.rim_finance_my_accounts() where currency_code='TST';
  if a.balance_minor_units<>5000 or a.available_minor_units<>5000 then raise exception 'incorrect sender balance'; end if;
  select count(*),coalesce(sum(amount_minor_units),0)
    into history_count,history_net from public.rim_finance_my_transactions(100);
  if history_count<>3 or history_net<>5000 then raise exception 'sender transaction history is not account-scoped'; end if;
  select count(*) into history_limit_count from public.rim_finance_my_transactions(1);
  if history_limit_count<>1 then raise exception 'transaction history limit was not enforced'; end if;
  select count(*) into history_limit_count from public.rim_finance_my_transactions(0);
  if history_limit_count<>1 then raise exception 'transaction history minimum limit was not clamped'; end if;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  select * into a from public.rim_finance_my_accounts() where currency_code='TST';
  if a.balance_minor_units<>5000 then raise exception 'incorrect recipient balance'; end if;
  select count(*),coalesce(sum(amount_minor_units),0)
    into history_count,history_net from public.rim_finance_my_transactions(100);
  if history_count<>2 or history_net<>5000 then raise exception 'recipient transaction history leaked another account'; end if;
  begin
    perform public.rim_finance_issue_to_user(u2,'TST',1,'user-cannot-issue-01');
    raise exception 'non-admin issued currency';
  exception when insufficient_privilege then null; end;
end
$test$;
reset role;

do $acl$
begin
  if has_schema_privilege('authenticated','rim_private','usage')
     or has_table_privilege('authenticated','rim_private.financial_entries','select')
     or has_table_privilege('anon','rim_private.financial_entries','select') then raise exception 'private schema exposed'; end if;
  if not has_function_privilege('authenticated','public.rim_finance_transfer(uuid,text,bigint,text)','execute')
     or has_function_privilege('anon','public.rim_finance_transfer(uuid,text,bigint,text)','execute')
 then raise exception 'incorrect RPC ACL'; end if;
end
$acl$;

update rim_private.financial_accounts set status='frozen'
 where owner_type='user' and owner_id='00000000-0000-4000-8000-000000000002' and currency_code='TST';
set role authenticated;
do $frozen$
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
  begin
    perform public.rim_finance_transfer('00000000-0000-4000-8000-000000000003','TST',1,'frozen-transfer-001');
    raise exception 'frozen account transfer succeeded';
  exception when object_not_in_prerequisite_state then null; end;
  begin
    perform public.rim_finance_create_hold('TST',1,'frozen-hold-000001',now()+interval '1 minute');
    raise exception 'frozen account hold succeeded';
  exception when object_not_in_prerequisite_state then null; end;
end
$frozen$;
reset role;

do $immutable$
declare tx uuid;
begin
  select id into tx from rim_private.financial_transactions where transaction_type='transfer' and status='posted' limit 1;
  begin
    update rim_private.financial_entries set amount_minor_units=amount_minor_units+1 where transaction_id=tx;
    raise exception 'posted entry update succeeded';
  exception when object_not_in_prerequisite_state then null; end;
  begin
    update rim_private.financial_transactions set description='tampered' where id=tx;
    raise exception 'posted transaction update succeeded';
  exception when object_not_in_prerequisite_state then null; end;
end
$immutable$;

do $empty$
declare tx uuid;
begin
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
  values ('00000000-0000-4000-8000-000000000001','empty-post-test-001',md5('empty-post-test'),'adjustment','empty post')
  returning id into tx;
  begin
    update rim_private.financial_transactions set status='posted',posted_at=now() where id=tx;
    set constraints all immediate;
    raise exception 'empty posted transaction passed';
  exception when check_violation then null; end;
  set constraints all deferred;
end
$empty$;
select 'RIM financial PostgreSQL 17 integration passed' as result;
