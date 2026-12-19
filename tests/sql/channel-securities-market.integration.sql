\set ON_ERROR_STOP on
-- Runs only after financial-core-ledger.integration.sql and user-owned-currencies.integration.sql
-- in a disposable PostgreSQL 17 database. Never run this fixture against production.
create table public.channels(
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete restrict,
  title text not null,
  created_at timestamptz not null default now()
);
insert into public.channels(id,owner_id,title) values
 ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000002','Channel Securities Test');

\i supabase/archive/unapplied/20261217150000_rim_channel_securities_market_v1.sql
\i supabase/archive/unapplied/20261220150000_rim_channel_securities_bond_lifecycle_v1.sql

set role authenticated;
do $securities$
declare
  equity_id uuid; bond_id uuid; market uuid; bond_market uuid;
  sell_order jsonb; buy_order jsonb; replay jsonb; changed_payload jsonb;
  partial_sell jsonb; self_buy jsonb; self_sell jsonb; snapshot jsonb;
  positions record; market_row record; channel_count integer;
  u1 constant uuid:='00000000-0000-4000-8000-000000000001';
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
  perform set_config('request.jwt.claim.sub',u2::text,false);
  select count(*) into channel_count from public.rim_security_my_channels()
    where channel_id='00000000-0000-4000-8000-000000000101';
  if channel_count<>1 then raise exception 'owned channel discovery did not return only the caller channel'; end if;

  equity_id:=public.rim_security_issue_instrument(
    '00000000-0000-4000-8000-000000000101','equity','RIMX','RIM Channel Equity',
    'Integration-test equity','USR2',1000,100,null,null,null,null,'issue-rimx-test-01'
  );
  if public.rim_security_issue_instrument(
    '00000000-0000-4000-8000-000000000101','equity','RIMX','RIM Channel Equity',
    'Integration-test equity','USR2',1000,100,null,null,null,null,'issue-rimx-test-01'
  ) is distinct from equity_id then raise exception 'issuance idempotency did not return the same instrument'; end if;

  bond_id:=public.rim_security_issue_instrument(
    '00000000-0000-4000-8000-000000000101','bond','RIMB1','RIM Channel Bond',
    'Integration-test bond','USR2',100,10000,10000,500,180,now()+interval '3 years','issue-rimb-test-01'
  );
  perform set_config('request.jwt.claim.sub',u3::text,false);
  begin
    perform public.rim_security_issue_instrument(
      '00000000-0000-4000-8000-000000000101','equity','NOPE','Unauthorized Issue',
      'Not allowed','USR2',10,100,null,null,null,null,'issue-forbidden-01'
    );
    raise exception 'non-owner issued securities for another channel';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',u2::text,false);

  select market_id into market from public.rim_security_list_markets() where instrument_id=equity_id;
  if market is null then raise exception 'issued equity market missing'; end if;
  select * into market_row from public.rim_security_list_markets() where market_id=market;
  if market_row.currency_code<>'USR2' or market_row.currency_fraction_digits<>3 then
    raise exception 'quote currency metadata/precision is incorrect';
  end if;

  -- Seller (channel owner) rests 20 whole shares at 0.100 USR2 per share.
  sell_order:=public.rim_security_place_limit_order(market,'sell',100,20,'security-sell-0001',null);
  if sell_order->>'status'<>'open' then raise exception 'sell order did not rest: %',sell_order; end if;

  -- Buyer has 40.000 USR2. The 2.400 USR2 limit reserve covers 20 shares at 0.120;
  -- execution must occur at the resting ask price of 1.00 USR2.
  perform set_config('request.jwt.claim.sub',u3::text,false);
  buy_order:=public.rim_security_place_limit_order(market,'buy',120,20,'security-buy-0001',null);
  if buy_order->>'status'<>'filled' or (buy_order->>'filled_quantity_units')::bigint<>20 then
    raise exception 'crossing security order did not fill: %',buy_order;
  end if;
  replay:=public.rim_security_place_limit_order(market,'buy',120,20,'security-buy-0001',null);
  if (replay->>'replayed')::boolean is distinct from true then raise exception 'security order idempotency replay failed'; end if;
  begin
    perform public.rim_security_place_limit_order(market,'buy',121,20,'security-buy-0001',null);
    raise exception 'security order idempotency accepted a changed payload';
  exception when invalid_parameter_value then null; end;

  select * into positions from public.rim_security_my_positions(100) where instrument_id=equity_id;
  if positions.quantity_units<>20 or positions.available_units<>20 or positions.reserved_units<>0 then
    raise exception 'buyer security position incorrect: %, %, %',positions.quantity_units,positions.available_units,positions.reserved_units;
  end if;
  select * into positions from public.rim_finance_my_accounts() where currency_code='USR2';
  if positions.balance_minor_units<>38000 then
    raise exception 'buyer cash settlement incorrect; expected 38000 minor units, got %',positions.balance_minor_units;
  end if;

  perform set_config('request.jwt.claim.sub',u2::text,false);
  select * into positions from public.rim_finance_my_accounts() where currency_code='USR2';
  if positions.balance_minor_units<>12000 then
    raise exception 'seller cash settlement incorrect; expected 12000 minor units, got %',positions.balance_minor_units;
  end if;

  -- Partial fill updates both the buyer cash hold and seller security hold.
  partial_sell:=public.rim_security_place_limit_order(market,'sell',110,15,'security-sell-0002',null);
  perform set_config('request.jwt.claim.sub',u3::text,false);
  buy_order:=public.rim_security_place_limit_order(market,'buy',120,10,'security-buy-0002',null);
  if buy_order->>'status'<>'filled' then raise exception 'partial-fill buyer order did not complete'; end if;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  select * into positions from public.rim_finance_my_accounts() where currency_code='USR2';
  if positions.balance_minor_units<>36900 then
    raise exception 'partial-fill buyer cash settlement incorrect; expected 36900 minor units, got %',positions.balance_minor_units;
  end if;
  perform set_config('request.jwt.claim.sub',u2::text,false);
  select * into positions from public.rim_finance_my_accounts() where currency_code='USR2';
  if positions.balance_minor_units<>13100 then
    raise exception 'partial-fill seller cash settlement incorrect; expected 13100 minor units, got %',positions.balance_minor_units;
  end if;
  select * into positions from public.rim_security_my_orders(100) where order_id=(partial_sell->>'order_id')::uuid;
  if positions.order_status<>'partial' or positions.remaining_quantity_units<>5 then
    raise exception 'resting seller order partial state incorrect: %, %',positions.order_status,positions.remaining_quantity_units;
  end if;
  if not public.rim_security_cancel_order((partial_sell->>'order_id')::uuid) then
    raise exception 'seller could not cancel the unfilled remainder';
  end if;
  if public.rim_security_cancel_order((partial_sell->>'order_id')::uuid) then
    raise exception 'cancelled security order was not idempotent';
  end if;

  -- Self-trade prevention cancels the incoming order and releases its reservation.
  self_buy:=public.rim_security_place_limit_order(market,'buy',80,5,'security-self-buy-01',null);
  self_sell:=public.rim_security_place_limit_order(market,'sell',70,5,'security-self-sell-01',null);
  if self_sell->>'status'<>'cancelled' or (self_sell->>'self_trade_prevented')::boolean is distinct from true then
    raise exception 'self-trade was not prevented';
  end if;
  if not public.rim_security_cancel_order((self_buy->>'order_id')::uuid) then
    raise exception 'resting self-trade order could not be cancelled';
  end if;

  -- A user without cash or shares cannot create a funded order.
  perform set_config('request.jwt.claim.sub',u1::text,false);
  begin
    perform public.rim_security_place_limit_order(market,'buy',1000,100,'security-underfunded-01',null);
    raise exception 'underfunded securities buy was accepted';
  exception when check_violation then null; end;
  begin
    perform public.rim_security_place_limit_order(market,'sell',100,1,'security-no-position-01',null);
    raise exception 'unowned securities sell was accepted';
  exception when check_violation then null; end;

  perform set_config('request.jwt.claim.sub',u3::text,false);
  snapshot:=public.rim_security_market_snapshot(market,20);
  if jsonb_array_length(snapshot->'recent_trades')<>2 then raise exception 'securities trade tape should contain two fills'; end if;
  if (snapshot->>'last_price_minor_units')::bigint<>110 then raise exception 'latest quote did not update after partial fill'; end if;
  if (select count(*) from public.rim_security_quote_ticks where market_id=market)<>2 then
    raise exception 'realtime quote ticks missing';
  end if;
  if (select count(*) from public.rim_security_my_positions(100) where instrument_id=equity_id)<>1 then
    raise exception 'buyer position disappeared';
  end if;

  -- Bond trading uses the same internal cash and securities journals.
  perform set_config('request.jwt.claim.sub',u2::text,false);
  select market_id into bond_market from public.rim_security_list_markets() where instrument_id=bond_id;
  if bond_market is null then raise exception 'issued bond market missing'; end if;
  sell_order:=public.rim_security_place_limit_order(bond_market,'sell',10000,2,'security-bond-sell-01',null);
  if sell_order->>'status'<>'open' then raise exception 'bond sell order did not rest: %',sell_order; end if;
  perform set_config('request.jwt.claim.sub',u3::text,false);
  buy_order:=public.rim_security_place_limit_order(bond_market,'buy',10000,2,'security-bond-buy-01',null);
  if buy_order->>'status'<>'filled' or (buy_order->>'filled_quantity_units')::bigint<>2 then
    raise exception 'bond buy order did not fill: %',buy_order;
  end if;
  buy_order:=public.rim_security_place_limit_order(bond_market,'buy',5000,1,'security-bond-resting-01',null);
  if buy_order->>'status'<>'open' then raise exception 'bond resting order did not remain open: %',buy_order; end if;
end
$securities$;
reset role;

-- Time-compress a disposable test bond. Disable only the immutable-terms guard
-- for this test fixture; production bond terms cannot be edited after issuance.
do $bond_time_setup$
declare bond_id uuid; v_maturity timestamptz;
begin
 select id into bond_id from rim_private.channel_securities where symbol='RIMB1';
 v_maturity:=clock_timestamp()-interval '1 second';
 alter table rim_private.channel_securities disable trigger channel_bond_terms_immutable;
 update rim_private.channel_securities set maturity_at=v_maturity,updated_at=clock_timestamp() where id=bond_id;
 alter table rim_private.channel_securities enable trigger channel_bond_terms_immutable;
 delete from rim_private.channel_bond_coupons where instrument_id=bond_id and coupon_number>1;
 update rim_private.channel_bond_coupons set record_at=v_maturity-interval '1 second',due_at=v_maturity
  where instrument_id=bond_id and coupon_number=1;
 update rim_private.channel_bond_redemptions set record_at=v_maturity,due_at=v_maturity where instrument_id=bond_id;
end
$bond_time_setup$;

do $bond_cashflows$
declare
  bond_id uuid; bond_market uuid; resting_order_id uuid; v_cash_hold_id uuid;
  buyer_balance_before bigint; buyer_balance_after bigint; issuer_balance_before bigint; issuer_balance_after bigint;
  coupon_total bigint; redemption_total bigint; cashflow_count integer; position_count integer;
  result jsonb; second_result jsonb; market_status text; instrument_status text; order_status text; hold_status text;
  u1 constant uuid:='00000000-0000-4000-8000-000000000001';
  u2 constant uuid:='00000000-0000-4000-8000-000000000002';
  u3 constant uuid:='00000000-0000-4000-8000-000000000003';
begin
 select id into bond_id from rim_private.channel_securities where symbol='RIMB1';
 select id into bond_market from rim_private.security_markets where instrument_id=bond_id;
 select id,cash_hold_id into resting_order_id,v_cash_hold_id from rim_private.security_orders
  where idempotency_key='security-bond-resting-01' and owner_user_id=u3;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0) into buyer_balance_before;
 perform set_config('request.jwt.claim.sub',u2::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0) into issuer_balance_before;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 result:=public.rim_security_admin_process_bond_obligations(50);
 if (result->'coupons'->>'paid')::integer<>1 then raise exception 'bond coupon was not paid: %',result; end if;
 if (result->'redemptions'->>'paid')::integer<>1 then raise exception 'bond principal was not redeemed: %',result; end if;

 perform set_config('request.jwt.claim.sub',u3::text,false);
 select count(*),coalesce(sum(amount_minor_units) filter(where cashflow_type='coupon'),0),
  coalesce(sum(amount_minor_units) filter(where cashflow_type='redemption'),0)
 into cashflow_count,coupon_total,redemption_total
 from public.rim_security_my_bond_cashflows(50) where instrument_id=bond_id;
 if cashflow_count<>2 or coupon_total<>4930 or redemption_total<>20000 then
  raise exception 'bond cashflow entitlements incorrect: rows %, coupon %, redemption %',cashflow_count,coupon_total,redemption_total;
 end if;
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0) into buyer_balance_after;
 if buyer_balance_after<>buyer_balance_before+24930 then
  raise exception 'bond holder cash balance incorrect: before %, after %',buyer_balance_before,buyer_balance_after;
 end if;
 select count(*) into position_count from public.rim_security_my_positions(100) where instrument_id=bond_id;
 if position_count<>0 then raise exception 'redeemed bond units remain in holder portfolio'; end if;

 perform set_config('request.jwt.claim.sub',u2::text,false);
 select coalesce((select balance_minor_units from public.rim_finance_my_accounts() where currency_code='USR2'),0) into issuer_balance_after;
 if issuer_balance_after<>issuer_balance_before-24930 then
  raise exception 'bond issuer funding delta incorrect: before %, after %',issuer_balance_before,issuer_balance_after;
 end if;

 select status into instrument_status from rim_private.channel_securities where id=bond_id;
 select status into market_status from rim_private.security_markets where id=bond_market;
 if instrument_status<>'matured' or market_status<>'paused' then
  raise exception 'maturity did not close the bond market: instrument %, market %',instrument_status,market_status;
 end if;
 select status into order_status from rim_private.security_orders where id=resting_order_id;
 select status into hold_status from rim_private.financial_holds where id=v_cash_hold_id;
 if order_status<>'expired' or hold_status<>'released' then
  raise exception 'maturity did not expire open orders and release buyer cash reserve: order %, hold %',order_status,hold_status;
 end if;

 perform set_config('request.jwt.claim.sub',u1::text,false);
 if exists(select 1 from public.rim_security_admin_list_bond_obligations(100)) then
  raise exception 'paid bond obligations remain in the admin queue';
 end if;
 second_result:=public.rim_security_admin_process_bond_obligations(50);
 if (second_result->'coupons'->>'processed')::integer<>0 or (second_result->'redemptions'->>'processed')::integer<>0 then
  raise exception 'bond cashflow processing was not idempotent: %',second_result;
 end if;
 perform set_config('request.jwt.claim.sub',u3::text,false);
 begin
  perform public.rim_security_place_limit_order(bond_market,'buy',10000,1,'security-bond-after-maturity',null);
  raise exception 'matured bond market accepted a new order';
 exception when object_not_in_prerequisite_state then null; end;
end
$bond_cashflows$;

do $securities_audit$
declare trade_count integer; cash_entry_count integer; position_entry_count integer; quote_tick_count integer;
begin
  if (select count(*) from rim_private.channel_securities
      where instrument_type='bond' and symbol='RIMB1' and coupon_rate_bps=500
        and coupon_period_days=180 and maturity_at<=now() and status='matured')<>1 then
    raise exception 'bond terms were not persisted exactly';
  end if;
  select count(*) into trade_count from rim_private.security_trades;
  select count(*) into cash_entry_count from rim_private.financial_entries e
    join rim_private.financial_transactions f on f.id=e.transaction_id
    join rim_private.security_trades t on t.financial_transaction_id=f.id;
  select count(*) into position_entry_count from rim_private.security_entries;
  select count(*) into quote_tick_count from public.rim_security_quote_ticks;
  if trade_count<>3 or cash_entry_count<>6 or position_entry_count<>13 or quote_tick_count<>3 then
    raise exception 'securities journal/trade/tick counts wrong: %, %, %, %',trade_count,cash_entry_count,position_entry_count,quote_tick_count;
  end if;
  if exists(
    select instrument_id from rim_private.security_entries group by transaction_id,instrument_id
    having sum(quantity_units) filter(where side='debit')<>sum(quantity_units) filter(where side='credit')
  ) then raise exception 'securities position journal is unbalanced'; end if;
  if exists(
    select f.id from rim_private.financial_transactions f
    join rim_private.security_trades t on t.financial_transaction_id=f.id
    join rim_private.financial_entries e on e.transaction_id=f.id
    group by f.id,e.currency_code
    having sum(e.amount_minor_units) filter(where e.side='debit')
      <>sum(e.amount_minor_units) filter(where e.side='credit')
  ) then raise exception 'cash settlement journal is unbalanced'; end if;
  if exists(select 1 from rim_private.security_accounts a
    join (select account_id,sum(case when side='credit' then quantity_units else -quantity_units end) balance
      from rim_private.security_entries group by account_id) b on b.account_id=a.id
    where a.owner_type='user' and b.balance<0) then raise exception 'negative user security position detected'; end if;
  if has_schema_privilege('authenticated','rim_private','usage')
     or has_table_privilege('authenticated','rim_private.security_entries','select')
     or has_table_privilege('authenticated','rim_private.security_orders','insert')
     or has_table_privilege('anon','rim_private.channel_securities','select') then
    raise exception 'private securities schema or tables are exposed directly';
  end if;
  if not has_function_privilege('authenticated','public.rim_security_place_limit_order(uuid,text,bigint,bigint,text,timestamp with time zone)','execute')
     or has_function_privilege('anon','public.rim_security_place_limit_order(uuid,text,bigint,bigint,text,timestamp with time zone)','execute')
     or not has_function_privilege('authenticated','public.rim_security_issue_instrument(uuid,text,text,text,text,text,bigint,bigint,bigint,integer,integer,timestamp with time zone,text)','execute')
     or has_function_privilege('anon','public.rim_security_issue_instrument(uuid,text,text,text,text,text,bigint,bigint,bigint,integer,integer,timestamp with time zone,text)','execute') then
    raise exception 'securities RPC ACLs are incorrect';
  end if;
  if not has_table_privilege('authenticated','public.rim_security_quote_ticks','select')
     or has_table_privilege('authenticated','public.rim_security_quote_ticks','insert')
     or has_table_privilege('anon','public.rim_security_quote_ticks','select') then
    raise exception 'quote tick table grants are incorrect';
  end if;
  if not (select relrowsecurity from pg_class where oid='rim_private.security_entries'::regclass)
     or not (select relrowsecurity from pg_class where oid='public.rim_security_quote_ticks'::regclass) then
    raise exception 'RLS is not enabled on securities journals and quote events';
  end if;
  if exists(select 1 from information_schema.columns where table_schema='public'
    and table_name='rim_security_quote_ticks' and column_name in ('buyer_user_id','seller_user_id','owner_user_id','account_id','order_id')) then
    raise exception 'private trader/account identifiers leaked into realtime ticks';
  end if;
end
$securities_audit$;

select 'RIM channel securities PostgreSQL 17 integration passed' as result;
