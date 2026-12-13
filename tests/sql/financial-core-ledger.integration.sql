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
\i supabase/migrations/20261209024610_rim_financial_core_v1.sql
\i supabase/migrations/20261209043314_rim_exchange_v1.sql
\i supabase/migrations/20261209063034_rim_banking_directory_v1.sql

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

-- Exchange integration tests. Client role accesses only public RPCs.
set role authenticated;
do $exchange$
declare
  market uuid; sell_order jsonb; buy_order jsonb; replay jsonb; partial_sell jsonb;
  book jsonb; my_orders_count integer; a record;
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
  perform public.rim_finance_create_currency('QTE','RIM Quote','Q',2::smallint,1000000::bigint);
  perform public.rim_finance_issue_to_user(u2,'QTE',10000,'qte-issue-test-01');
  market:=public.rim_exchange_create_market('TST','QTE');
  if market is null then raise exception 'market creation failed'; end if;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  sell_order:=public.rim_exchange_place_limit_order(market,'sell',200,100,'exchange-sell-0001',null);
  if sell_order->>'status'<>'open' then raise exception 'resting sell order did not open'; end if;

  perform set_config('request.jwt.claim.sub',u2::text,false);
  buy_order:=public.rim_exchange_place_limit_order(market,'buy',300,100,'exchange-buy-0001',null);
  if buy_order->>'status'<>'filled' or (buy_order->>'filled_quantity_minor_units')::bigint<>100 then
    raise exception 'crossing buy order did not fill atomically: %',buy_order;
  end if;
  replay:=public.rim_exchange_place_limit_order(market,'buy',300,100,'exchange-buy-0001',null);
  if (replay->>'replayed')::boolean is distinct from true then raise exception 'exchange idempotency replay failed'; end if;
  select * into a from public.rim_finance_my_accounts() where currency_code='TST';
  if a.balance_minor_units<>5100 then raise exception 'buyer did not receive base currency: %',a.balance_minor_units; end if;
  select * into a from public.rim_finance_my_accounts() where currency_code='QTE';
  if a.balance_minor_units<>9800 then raise exception 'buyer quote balance incorrect: %',a.balance_minor_units; end if;

  book:=public.rim_exchange_order_book(market,20);
  if jsonb_array_length(book->'recent_trades')<>1 then raise exception 'public market trade tape missing'; end if;
  if jsonb_array_length(book->'bids')<>0 or jsonb_array_length(book->'asks')<>0 then raise exception 'filled order remained on book'; end if;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  partial_sell:=public.rim_exchange_place_limit_order(market,'sell',200,150,'exchange-sell-0002',null);
  if partial_sell->>'status'<>'open' then raise exception 'second resting order did not open'; end if;
  perform set_config('request.jwt.claim.sub',u2::text,false);
  buy_order:=public.rim_exchange_place_limit_order(market,'buy',250,100,'exchange-buy-0002',null);
  if buy_order->>'status'<>'filled' then raise exception 'partial-fill buyer order not filled'; end if;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  select * into a from public.rim_exchange_my_orders(100) where order_id=(partial_sell->>'order_id')::uuid;
  if a.order_status<>'partial' or a.remaining_quantity_minor_units<>50 then
    raise exception 'resting order partial quantity incorrect: %, %',a.order_status,a.remaining_quantity_minor_units;
  end if;
  if not public.rim_exchange_cancel_order((partial_sell->>'order_id')::uuid) then raise exception 'owner cancel failed'; end if;
  perform set_config('request.jwt.claim.sub',u2::text,false);
  if public.rim_exchange_cancel_order((partial_sell->>'order_id')::uuid) then raise exception 'non-owner cancelled another user order'; end if;
  if public.rim_exchange_cancel_order((buy_order->>'order_id')::uuid) then raise exception 'filled order cancellation should be a no-op'; end if;

  begin
    perform public.rim_exchange_create_market('TST','QTE');
    raise exception 'non-admin created a market';
  exception when insufficient_privilege then null; end;

  sell_order:=public.rim_exchange_place_limit_order(market,'buy',150,10,'exchange-self-buy-01',null);
  if sell_order->>'status'<>'open' then raise exception 'self-trade fixture buy order did not rest'; end if;
  buy_order:=public.rim_exchange_place_limit_order(market,'sell',100,10,'exchange-self-sell-01',null);
  if buy_order->>'status'<>'cancelled' or (buy_order->>'self_trade_prevented')::boolean is distinct from true then
    raise exception 'self-trade prevention did not cancel incoming order';
  end if;
  if not public.rim_exchange_cancel_order((sell_order->>'order_id')::uuid) then raise exception 'self-trade resting order cancel failed'; end if;

  begin
    perform public.rim_exchange_place_limit_order(market,'buy',999999,999999,'exchange-overfund-01',null);
    raise exception 'exchange accepted an underfunded order';
  exception when check_violation then null; end;

  select count(*) into my_orders_count from public.rim_exchange_my_orders(100);
  if my_orders_count<3 then raise exception 'account-scoped order history missing'; end if;
end
$exchange$;
reset role;

do $exchange_audit$
declare trade_count integer; transaction_count integer; entry_count integer; released_count integer; trade_id uuid;
begin
  select count(*) into trade_count from rim_private.exchange_trades;
  select count(*) into transaction_count from rim_private.financial_transactions
    where transaction_type='exchange' and status='posted';
  select count(*) into entry_count from rim_private.financial_entries e
    join rim_private.financial_transactions t on t.id=e.transaction_id
    where t.transaction_type='exchange';
  if trade_count<>2 or transaction_count<>2 or entry_count<>8 then
    raise exception 'expected 2 trades, 2 posted transactions and 8 journal entries; got %, %, %',
      trade_count,transaction_count,entry_count;
  end if;
  if exists (
    select currency_code
    from rim_private.financial_entries e
    join rim_private.financial_transactions t on t.id=e.transaction_id
    where t.transaction_type='exchange'
    group by currency_code
    having sum(amount_minor_units) filter(where side='debit')
      <> sum(amount_minor_units) filter(where side='credit')
  ) then raise exception 'exchange journal is not balanced per currency'; end if;
  select count(*) into released_count from rim_private.financial_holds
    where actor_user_id='00000000-0000-4000-8000-000000000002'
      and idempotency_key='exch-exchange-self-buy-01' and status='released';
  if released_count<>1 then raise exception 'self-trade prevention did not release the resting bid reservation'; end if;
  select id into trade_id from rim_private.exchange_trades order by created_at,id limit 1;
  begin
    update rim_private.exchange_trades set execution_price_minor_units=execution_price_minor_units+1 where id=trade_id;
    raise exception 'append-only trade record was mutable';
  exception when object_not_in_prerequisite_state then null; end;
end
$exchange_audit$;

do $exchange_acl$
begin
  if has_schema_privilege('authenticated','rim_private','usage')
     or has_table_privilege('authenticated','rim_private.exchange_orders','select')
     or has_table_privilege('anon','rim_private.exchange_trades','select') then
    raise exception 'exchange tables are exposed directly';
  end if;
  if not has_function_privilege('authenticated','public.rim_exchange_place_limit_order(uuid,text,bigint,bigint,text,timestamp with time zone)','execute')
     or has_function_privilege('anon','public.rim_exchange_place_limit_order(uuid,text,bigint,bigint,text,timestamp with time zone)','execute')
     or not has_function_privilege('authenticated','public.rim_exchange_create_market(text,text)','execute')
     or has_function_privilege('anon','public.rim_exchange_create_market(text,text)','execute')
     or not has_function_privilege('authenticated','public.rim_exchange_order_book(uuid,integer)','execute')
     or has_function_privilege('anon','public.rim_exchange_order_book(uuid,integer)','execute')
     or not has_function_privilege('authenticated','public.rim_exchange_cancel_order(uuid)','execute')
     or has_function_privilege('anon','public.rim_exchange_cancel_order(uuid)','execute') then
    raise exception 'exchange RPC ACL is incorrect';
  end if;
end
$exchange_acl$;

set role authenticated;
do $bank$
declare
  v_bank_id uuid;
  v_deposit_id uuid;
  v_loan_id uuid;
  v_member_role text;
  v_member_count bigint;
  v_deposit_count bigint;
  v_loan_count bigint;
  v_audit_count bigint;
  u1 constant uuid := '00000000-0000-4000-8000-000000000001';
  u2 constant uuid := '00000000-0000-4000-8000-000000000002';
  u3 constant uuid := '00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',u2::text,false);
  v_bank_id := public.rim_bank_create('RIM Test Bank','RIMTEST','PostgreSQL 17 integration fixture');
  if v_bank_id is null then raise exception 'bank creation returned no id'; end if;

  begin
    perform public.rim_bank_set_status(v_bank_id,'active');
    raise exception 'non-admin activated a bank';
  exception when insufficient_privilege then null; end;

  perform public.rim_bank_add_member(v_bank_id,u3,'cashier');
  -- A membership upsert must never demote the immutable owner role.
  perform public.rim_bank_add_member(v_bank_id,u2,'cashier');
  select member_role into v_member_role
    from public.rim_bank_list_members(v_bank_id) where user_id=u2;
  if v_member_role is distinct from 'owner' then raise exception 'bank owner role was overwritten'; end if;
  select count(*) into v_member_count from public.rim_bank_list_members(v_bank_id);
  if v_member_count<>2 then raise exception 'bank member list is incomplete: %',v_member_count; end if;

  perform set_config('request.jwt.claim.sub',u1::text,false);
  perform public.rim_bank_set_status(v_bank_id,'active');

  perform set_config('request.jwt.claim.sub',u2::text,false);
  v_deposit_id := public.rim_bank_create_deposit_product(v_bank_id,'Test Deposit','TST',1000,100000,500,365);
  v_loan_id := public.rim_bank_create_loan_product(v_bank_id,'Test Loan','TST',1000,100000,1200,12);
  perform public.rim_bank_set_product_status(v_deposit_id,'deposit','active');
  perform public.rim_bank_set_product_status(v_loan_id,'loan','active');

  begin
    perform public.rim_bank_create_loan_product(v_bank_id,'Null Rate','TST',1000,100000,null,12);
    raise exception 'null loan rate was accepted';
  exception when not_null_violation then null; end;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  begin
    perform public.rim_bank_list_members(v_bank_id);
    raise exception 'cashier listed bank members';
  exception when insufficient_privilege then null; end;
  begin
    perform public.rim_bank_create_deposit_product(v_bank_id,'Unauthorized Deposit','TST',1000,100000,500,365);
    raise exception 'cashier created a deposit product';
  exception when insufficient_privilege then null; end;
  begin
    perform public.rim_bank_audit(v_bank_id,50);
    raise exception 'cashier read the bank audit log';
  exception when insufficient_privilege then null; end;

  -- Active product catalogues are public to authenticated users; management and audit remain role-gated.
  select count(*) into v_deposit_count
    from public.rim_bank_list_deposit_products(v_bank_id) where product_status='active';
  select count(*) into v_loan_count
    from public.rim_bank_list_loan_products(v_bank_id) where product_status='active';
  if v_deposit_count<>1 or v_loan_count<>1 then
    raise exception 'active product catalogues incorrect: deposits %, loans %',v_deposit_count,v_loan_count;
  end if;

  perform set_config('request.jwt.claim.sub',u2::text,false);
  select count(*) into v_audit_count from public.rim_bank_audit(v_bank_id,50);
  if v_audit_count<5 then raise exception 'bank audit history incomplete: %',v_audit_count; end if;
end
$bank$;
reset role;

do $bank_acl$
declare
  v_rls_tables integer;
  v_auth_rpcs integer;
begin
  select count(*) into v_rls_tables
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='rim_private'
    and c.relname in ('banks','bank_members','bank_deposit_products','bank_loan_products','bank_audit_events')
    and c.relrowsecurity;
  if v_rls_tables<>5 then raise exception 'expected five RLS-protected bank tables, got %',v_rls_tables; end if;

  select count(*) into v_auth_rpcs
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname like 'rim_bank_%'
    and p.prosecdef
    and p.proconfig is not null
    and has_function_privilege('authenticated',p.oid,'execute')
    and not has_function_privilege('anon',p.oid,'execute');
  if v_auth_rpcs<>12 then raise exception 'expected twelve pinned authenticated-only bank RPCs, got %',v_auth_rpcs; end if;

  if has_schema_privilege('authenticated','rim_private','usage')
     or has_table_privilege('authenticated','rim_private.banks','select')
     or has_table_privilege('anon','rim_private.bank_members','select') then
    raise exception 'private bank schema is directly exposed';
  end if;
end
$bank_acl$;

-- Exercise the staged RUB settlement-currency exchange guard in disposable PostgreSQL.
-- Create a legacy market with an open order and active reservation before the guard.
create temporary table finance_rub_guard_fixture(market_id uuid,order_id uuid,hold_id uuid) on commit preserve rows;
do $rub_fixture$
declare
  v_market_id uuid;
  v_account_id uuid;
  v_hold_id uuid;
  v_order_id uuid;
  v_admin constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  perform set_config('request.jwt.claim.sub',v_admin::text,false);
  perform public.rim_finance_create_currency('RUB-RIM','Russian Ruble','₽',2::smallint,null);
  v_account_id := public.rim_finance_open_my_wallet('RUB-RIM');
  insert into rim_private.exchange_markets(base_currency_code,quote_currency_code,created_by)
    values('RUB-RIM','TST',v_admin)
    returning id into v_market_id;
  update rim_private.financial_currencies set allow_trading=true where currency_code='RUB-RIM';
  insert into rim_private.financial_holds(
    account_id,actor_user_id,idempotency_key,request_hash,amount_minor_units,status,expires_at
  ) values(v_account_id,v_admin,'rub-guard-hold-01',repeat('a',32),100,'active',now()+interval '1 day')
    returning id into v_hold_id;
  insert into rim_private.exchange_orders(
    market_id,owner_user_id,side,limit_price_minor_units,quantity_minor_units,
    filled_quantity_minor_units,status,hold_id,idempotency_key,request_hash,expires_at
  ) values(v_market_id,v_admin,'sell',100,100,0,'open',v_hold_id,'rub-guard-order-01',repeat('b',32),now()+interval '1 day')
    returning id into v_order_id;
  insert into finance_rub_guard_fixture values(v_market_id,v_order_id,v_hold_id);
end
$rub_fixture$;

\i supabase/archive/unapplied/20261213120000_rim_rub_not_exchange_tradable.sql

do $rub_guard$
declare
  v_market_id uuid;
  v_order_id uuid;
  v_hold_id uuid;
  v_status text;
  v_order_status text;
  v_hold_status text;
  v_allow_trading boolean;
  v_currency_name text;
  v_currency_symbol text;
  v_admin constant uuid := '00000000-0000-4000-8000-000000000001';
begin
  select market_id,order_id,hold_id into v_market_id,v_order_id,v_hold_id from finance_rub_guard_fixture;
  select status into v_status from rim_private.exchange_markets where id=v_market_id;
  if v_status is distinct from 'retired' then
    raise exception 'legacy RUB market was not retired';
  end if;
  select allow_trading,name,symbol into v_allow_trading,v_currency_name,v_currency_symbol
    from rim_private.financial_currencies where currency_code='RUB-RIM';
  if v_allow_trading is distinct from false then
    raise exception 'RUB-RIM currency trading flag was not disabled';
  end if;
  if v_currency_name is distinct from 'Российский рубль' or v_currency_symbol is distinct from '₽' then
    raise exception 'RUB currency catalogue metadata was not normalized';
  end if;
  select status into v_order_status from rim_private.exchange_orders where id=v_order_id;
  select status into v_hold_status from rim_private.financial_holds where id=v_hold_id;
  if v_order_status is distinct from 'cancelled' then
    raise exception 'open RUB exchange order was not cancelled';
  end if;
  if v_hold_status is distinct from 'released' then
    raise exception 'RUB exchange reservation was not released';
  end if;

  begin
    insert into rim_private.exchange_markets(base_currency_code,quote_currency_code,created_by)
      values('RUB-RIM','TST',v_admin);
    raise exception 'RUB-RIM market creation was accepted';
  exception when check_violation then
    if sqlerrm <> 'rub_is_not_exchange_tradable' then raise; end if;
  end;

  begin
    insert into rim_private.exchange_markets(base_currency_code,quote_currency_code,created_by)
      values('RUB','TST',v_admin);
    raise exception 'RUB market creation was accepted';
  exception when check_violation then
    if sqlerrm <> 'rub_is_not_exchange_tradable' then raise; end if;
  end;

  begin
    perform public.rim_exchange_create_market('RUB-RIM','TST');
    raise exception 'RUB-RIM exchange RPC market creation was accepted';
  exception when check_violation then
    if sqlerrm <> 'rub_is_not_exchange_tradable' then raise; end if;
  end;

  begin
    insert into rim_private.exchange_orders(market_id) values(v_market_id);
    raise exception 'RUB exchange order was accepted';
  exception when check_violation then
    if sqlerrm <> 'rub_is_not_exchange_tradable' then raise; end if;
  end;

  begin
    insert into rim_private.exchange_trades(market_id) values(v_market_id);
    raise exception 'RUB exchange trade was accepted';
  exception when check_violation then
    if sqlerrm <> 'rub_is_not_exchange_tradable' then raise; end if;
  end;
end
$rub_guard$;

select 'RIM financial, exchange, bank and RUB guard PostgreSQL 17 integration passed' as result;
