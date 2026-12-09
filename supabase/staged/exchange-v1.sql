-- STAGED ONLY. Do not apply to production until the isolated PostgreSQL 17 gate succeeds.
-- RIM Exchange v1 — server-side limit-order market and atomic ledger settlement.
-- Closed-loop virtual currencies only. No real-money assets, custody or external settlement.
-- Limit price is quote-currency minor units per one whole base-currency unit; order quantity is base-currency minor units.
begin;

alter table rim_private.financial_transactions
  drop constraint if exists financial_transactions_transaction_type_check;
alter table rim_private.financial_transactions
  add constraint financial_transactions_transaction_type_check
  check (transaction_type in ('transfer','issuance','adjustment','exchange'));

create table if not exists rim_private.exchange_markets (
  id uuid primary key default gen_random_uuid(),
  base_currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  quote_currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  status text not null default 'active' check (status in ('active','paused','retired')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exchange_market_distinct_currencies check (base_currency_code <> quote_currency_code),
  constraint exchange_market_pair_unique unique(base_currency_code,quote_currency_code)
);
create index if not exists exchange_markets_status_idx on rim_private.exchange_markets(status,created_at desc);

create table if not exists rim_private.exchange_orders (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references rim_private.exchange_markets(id) on delete restrict,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  side text not null check (side in ('buy','sell')),
  limit_price_minor_units bigint not null check (limit_price_minor_units > 0),
  quantity_minor_units bigint not null check (quantity_minor_units > 0),
  filled_quantity_minor_units bigint not null default 0
    check (filled_quantity_minor_units >= 0 and filled_quantity_minor_units <= quantity_minor_units),
  status text not null default 'open' check (status in ('open','partial','filled','cancelled','expired')),
  hold_id uuid not null unique references rim_private.financial_holds(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,160}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint exchange_order_owner_idempotency_unique unique(owner_user_id,idempotency_key),
  constraint exchange_order_state_consistent check (
    (status='open' and filled_quantity_minor_units=0) or
    (status='partial' and filled_quantity_minor_units>0 and filled_quantity_minor_units<quantity_minor_units) or
    (status='filled' and filled_quantity_minor_units=quantity_minor_units) or
    status in ('cancelled','expired')
  )
);
create index if not exists exchange_orders_book_buy_idx
  on rim_private.exchange_orders(market_id,limit_price_minor_units desc,created_at,id)
  where side='buy' and status in ('open','partial');
create index if not exists exchange_orders_book_sell_idx
  on rim_private.exchange_orders(market_id,limit_price_minor_units,created_at,id)
  where side='sell' and status in ('open','partial');
create index if not exists exchange_orders_owner_idx
  on rim_private.exchange_orders(owner_user_id,created_at desc,id desc);

create table if not exists rim_private.exchange_trades (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references rim_private.exchange_markets(id) on delete restrict,
  buy_order_id uuid not null references rim_private.exchange_orders(id) on delete restrict,
  sell_order_id uuid not null references rim_private.exchange_orders(id) on delete restrict,
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  seller_user_id uuid not null references auth.users(id) on delete restrict,
  execution_price_minor_units bigint not null check (execution_price_minor_units > 0),
  quantity_minor_units bigint not null check (quantity_minor_units > 0),
  quote_notional_minor_units bigint not null check (quote_notional_minor_units > 0),
  financial_transaction_id uuid not null unique references rim_private.financial_transactions(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  constraint exchange_trade_distinct_parties check (buyer_user_id <> seller_user_id)
);
create index if not exists exchange_trades_market_created_idx
  on rim_private.exchange_trades(market_id,created_at desc,id desc);

alter table rim_private.exchange_markets enable row level security;
alter table rim_private.exchange_orders enable row level security;
alter table rim_private.exchange_trades enable row level security;
revoke all on rim_private.exchange_markets,rim_private.exchange_orders,rim_private.exchange_trades from public,anon,authenticated;
grant select,insert,update,delete on rim_private.exchange_markets,rim_private.exchange_orders,rim_private.exchange_trades to service_role;

create or replace function rim_private.guard_exchange_trade()
returns trigger language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $$
begin
  raise exception 'exchange_trades_are_append_only' using errcode='55000';
end;
$$;
create trigger exchange_trades_append_only
before update or delete on rim_private.exchange_trades
for each row execute function rim_private.guard_exchange_trade();

create or replace function rim_private.expire_exchange_orders(p_market_id uuid default null)
returns integer language plpgsql security definer
set search_path = pg_catalog, rim_private
as $$
declare v_count integer;
begin
  with expired as (
    update rim_private.exchange_orders o
      set status='expired',updated_at=now()
    where (p_market_id is null or o.market_id=p_market_id)
      and o.status in ('open','partial') and o.expires_at<=clock_timestamp()
    returning o.hold_id
  )
  update rim_private.financial_holds h
    set status='expired',updated_at=now()
  where h.id in (select hold_id from expired) and h.status='active';
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;
revoke all on function rim_private.expire_exchange_orders(uuid) from public,anon,authenticated;

create or replace function public.rim_exchange_create_market(p_base_currency_code text,p_quote_currency_code text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_market uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'exchange_admin_required' using errcode='42501';
  end if;
  if p_base_currency_code is null or p_quote_currency_code is null
     or p_base_currency_code=p_quote_currency_code then
    raise exception 'invalid_exchange_market' using errcode='22023';
  end if;
  perform 1 from rim_private.financial_currencies
    where currency_code in (p_base_currency_code,p_quote_currency_code) and status='active'
    order by currency_code for update;
  if (select count(*) from rim_private.financial_currencies
      where currency_code in (p_base_currency_code,p_quote_currency_code) and status='active')<>2 then
    raise exception 'exchange_currency_not_active' using errcode='22023';
  end if;
  update rim_private.financial_currencies set allow_trading=true,updated_at=now()
    where currency_code in (p_base_currency_code,p_quote_currency_code);
  insert into rim_private.exchange_markets(base_currency_code,quote_currency_code,created_by)
    values(p_base_currency_code,p_quote_currency_code,v_actor)
    on conflict(base_currency_code,quote_currency_code) do update set
      status='active',updated_at=now()
    returning id into v_market;
  return v_market;
end;
$$;

create or replace function public.rim_exchange_list_markets()
returns table(
  market_id uuid,base_currency_code text,base_currency_name text,base_symbol text,base_fraction_digits smallint,
  quote_currency_code text,quote_currency_name text,quote_symbol text,quote_fraction_digits smallint,
  market_status text,created_at timestamptz
)
language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
  select m.id,b.currency_code,b.name,b.symbol,b.fraction_digits,
    q.currency_code,q.name,q.symbol,q.fraction_digits,m.status,m.created_at
  from rim_private.exchange_markets m
  join rim_private.financial_currencies b on b.currency_code=m.base_currency_code
  join rim_private.financial_currencies q on q.currency_code=m.quote_currency_code
  where m.status in ('active','paused')
  order by m.created_at,m.id
$$;

create or replace function public.rim_exchange_order_book(p_market_id uuid,p_depth integer default 20)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_market rim_private.exchange_markets%rowtype; v_bids jsonb; v_asks jsonb; v_trades jsonb;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select * into v_market from rim_private.exchange_markets where id=p_market_id for update;
  if not found then raise exception 'exchange_market_not_found' using errcode='P0002'; end if;
  perform rim_private.expire_exchange_orders(p_market_id);
  select coalesce(jsonb_agg(jsonb_build_object('price_minor_units',levels.price,'quantity_minor_units',levels.quantity,'order_count',levels.orders)
    order by levels.price desc),'[]'::jsonb) into v_bids
  from (
    select limit_price_minor_units price,sum(quantity_minor_units-filled_quantity_minor_units)::bigint quantity,count(*)::integer orders
    from rim_private.exchange_orders
    where market_id=p_market_id and side='buy' and status in ('open','partial') and expires_at>clock_timestamp()
    group by limit_price_minor_units order by limit_price_minor_units desc limit least(greatest(coalesce(p_depth,20),1),50)
  ) levels;
  select coalesce(jsonb_agg(jsonb_build_object('price_minor_units',levels.price,'quantity_minor_units',levels.quantity,'order_count',levels.orders)
    order by levels.price asc),'[]'::jsonb) into v_asks
  from (
    select limit_price_minor_units price,sum(quantity_minor_units-filled_quantity_minor_units)::bigint quantity,count(*)::integer orders
    from rim_private.exchange_orders
    where market_id=p_market_id and side='sell' and status in ('open','partial') and expires_at>clock_timestamp()
    group by limit_price_minor_units order by limit_price_minor_units asc limit least(greatest(coalesce(p_depth,20),1),50)
  ) levels;
  select coalesce(jsonb_agg(jsonb_build_object(
    'trade_id',t.id,'price_minor_units',t.execution_price_minor_units,
    'quantity_minor_units',t.quantity_minor_units,'quote_notional_minor_units',t.quote_notional_minor_units,
    'created_at',t.created_at) order by t.created_at desc,t.id desc),'[]'::jsonb)
    into v_trades from (
      select * from rim_private.exchange_trades where market_id=p_market_id
      order by created_at desc,id desc limit 30
    ) t;
  return jsonb_build_object(
    'market_id',v_market.id,'base_currency_code',v_market.base_currency_code,
    'quote_currency_code',v_market.quote_currency_code,'status',v_market.status,
    'bids',v_bids,'asks',v_asks,'recent_trades',v_trades
  );
end;
$$;

create or replace function public.rim_exchange_my_orders(p_limit integer default 50)
returns table(
  order_id uuid,market_id uuid,base_currency_code text,quote_currency_code text,
  side text,limit_price_minor_units bigint,quantity_minor_units bigint,
  filled_quantity_minor_units bigint,remaining_quantity_minor_units bigint,
  order_status text,created_at timestamptz,expires_at timestamptz
)
language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
  select o.id,o.market_id,m.base_currency_code,m.quote_currency_code,o.side,
    o.limit_price_minor_units,o.quantity_minor_units,o.filled_quantity_minor_units,
    o.quantity_minor_units-o.filled_quantity_minor_units,o.status,o.created_at,o.expires_at
  from rim_private.exchange_orders o
  join rim_private.exchange_markets m on m.id=o.market_id
  where o.owner_user_id=auth.uid()
  order by o.created_at desc,o.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$$;

create or replace function public.rim_exchange_place_limit_order(
  p_market_id uuid,p_side text,p_limit_price_minor_units bigint,
  p_quantity_minor_units bigint,p_idempotency_key text,p_expires_at timestamptz default null
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_market rim_private.exchange_markets%rowtype;
  v_order uuid; v_hold uuid; v_existing rim_private.exchange_orders%rowtype;
  v_hash text; v_reserve_account uuid; v_balance numeric; v_reserved numeric;
  v_reserve numeric; v_base_digits smallint; v_base_scale numeric; v_expiry timestamptz; v_counter rim_private.exchange_orders%rowtype;
  v_buy_order uuid; v_sell_order uuid; v_buyer uuid; v_seller uuid;
  v_buy_account uuid; v_sell_account uuid; v_buyer_base uuid; v_seller_base uuid;
  v_buyer_quote uuid; v_seller_quote uuid; v_trade uuid; v_tx uuid;
  v_qty bigint; v_remaining bigint; v_price bigint; v_notional numeric;
  v_fill_count integer:=0; v_fills jsonb:='[]'::jsonb; v_status text;
  v_candidate_owners uuid[];
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_side is null or p_side not in ('buy','sell') or p_limit_price_minor_units is null or p_limit_price_minor_units<=0
     or p_quantity_minor_units is null or p_quantity_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$'
     or (p_expires_at is not null and (p_expires_at<=clock_timestamp() or p_expires_at>clock_timestamp()+interval '30 days')) then
    raise exception 'invalid_exchange_order' using errcode='22023';
  end if;
  v_expiry:=coalesce(p_expires_at,clock_timestamp()+interval '30 days');
  v_hash:=md5(concat_ws('|','limit',p_market_id::text,p_side,p_limit_price_minor_units::text,p_quantity_minor_units::text,coalesce(p_expires_at::text,'default-30d')));
  select * into v_market from rim_private.exchange_markets where id=p_market_id for update;
  if not found then raise exception 'exchange_market_not_found' using errcode='P0002'; end if;
  if v_market.status<>'active' then raise exception 'exchange_market_not_active' using errcode='55000'; end if;
  select fraction_digits into v_base_digits from rim_private.financial_currencies where currency_code=v_market.base_currency_code;
  v_base_scale:=power(10::numeric,v_base_digits);
  if not exists(select 1 from rim_private.financial_currencies
      where currency_code=v_market.base_currency_code and status='active' and allow_trading)
     or not exists(select 1 from rim_private.financial_currencies
      where currency_code=v_market.quote_currency_code and status='active' and allow_trading) then
    raise exception 'exchange_currency_trading_disabled' using errcode='55000';
  end if;
  perform rim_private.expire_exchange_orders(p_market_id);

  select * into v_existing from rim_private.exchange_orders
    where owner_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('order_id',v_existing.id,'status',v_existing.status,
      'filled_quantity_minor_units',v_existing.filled_quantity_minor_units,'replayed',true);
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,v_market.base_currency_code,'liability'),
          ('user',v_actor,v_market.quote_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;

  if p_side='buy' then
    select coalesce(array_agg(distinct owner_user_id),'{}'::uuid[]) into v_candidate_owners
    from rim_private.exchange_orders
    where market_id=p_market_id and side='sell' and status in ('open','partial')
      and expires_at>clock_timestamp() and limit_price_minor_units<=p_limit_price_minor_units;
  else
    select coalesce(array_agg(distinct owner_user_id),'{}'::uuid[]) into v_candidate_owners
    from rim_private.exchange_orders
    where market_id=p_market_id and side='buy' and status in ('open','partial')
      and expires_at>clock_timestamp() and limit_price_minor_units>=p_limit_price_minor_units;
  end if;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    select 'user',owners.user_id,codes.currency_code,'liability'
    from unnest(v_candidate_owners) owners(user_id)
    cross join (values(v_market.base_currency_code),(v_market.quote_currency_code)) codes(currency_code)
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;

  perform id from rim_private.financial_accounts
    where owner_type='user' and owner_id=any(array_append(v_candidate_owners,v_actor))
      and currency_code in (v_market.base_currency_code,v_market.quote_currency_code)
      and account_type='liability'
    order by id for update;

  if p_side='buy' then
    select id into v_reserve_account from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_actor and currency_code=v_market.quote_currency_code and account_type='liability';
    v_reserve:=ceil(p_limit_price_minor_units::numeric*p_quantity_minor_units::numeric/v_base_scale);
  else
    select id into v_reserve_account from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_actor and currency_code=v_market.base_currency_code and account_type='liability';
    v_reserve:=p_quantity_minor_units;
  end if;
  if v_reserve<=0 or v_reserve>9223372036854775807 then
    raise exception 'exchange_reserve_overflow' using errcode='22003';
  end if;
  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_reserve_account;
  select coalesce(sum(amount_minor_units),0) into v_reserved
    from rim_private.financial_holds where account_id=v_reserve_account and status='active' and expires_at>clock_timestamp();
  if v_balance-v_reserved<v_reserve then
    raise exception 'insufficient_available_balance' using errcode='23514';
  end if;
  insert into rim_private.financial_holds(account_id,actor_user_id,idempotency_key,request_hash,amount_minor_units,expires_at)
    values(v_reserve_account,v_actor,'exch-'||p_idempotency_key,v_hash,v_reserve::bigint,v_expiry)
    returning id into v_hold;
  insert into rim_private.exchange_orders(
    market_id,owner_user_id,side,limit_price_minor_units,quantity_minor_units,
    hold_id,idempotency_key,request_hash,expires_at
  ) values (
    p_market_id,v_actor,p_side,p_limit_price_minor_units,p_quantity_minor_units,
    v_hold,p_idempotency_key,v_hash,v_expiry
  ) returning id into v_order;

  v_remaining:=p_quantity_minor_units;
  loop
    if p_side='buy' then
      select * into v_counter from rim_private.exchange_orders
      where market_id=p_market_id and side='sell' and status in ('open','partial')
        and expires_at>clock_timestamp() and limit_price_minor_units<=p_limit_price_minor_units
        and quantity_minor_units>filled_quantity_minor_units
      order by limit_price_minor_units asc,created_at asc,id asc
      limit 1 for update;
    else
      select * into v_counter from rim_private.exchange_orders
      where market_id=p_market_id and side='buy' and status in ('open','partial')
        and expires_at>clock_timestamp() and limit_price_minor_units>=p_limit_price_minor_units
        and quantity_minor_units>filled_quantity_minor_units
      order by limit_price_minor_units desc,created_at asc,id asc
      limit 1 for update;
    end if;
    if not found or v_remaining=0 then exit; end if;
    if v_counter.owner_user_id=v_actor then
      update rim_private.exchange_orders set status='cancelled',updated_at=now() where id=v_order;
      update rim_private.financial_holds set status='released',updated_at=now() where id=v_hold and status='active';
      return jsonb_build_object('order_id',v_order,'status','cancelled',
        'filled_quantity_minor_units',p_quantity_minor_units-v_remaining,'self_trade_prevented',true,'replayed',false,'fill_count',v_fill_count,'fills',v_fills);
    end if;

    v_qty:=least(v_remaining,v_counter.quantity_minor_units-v_counter.filled_quantity_minor_units);
    v_price:=v_counter.limit_price_minor_units; -- resting order price
    v_notional:=floor(v_price::numeric*v_qty::numeric/v_base_scale);
    if v_notional<=0 then raise exception 'exchange_fill_below_quote_precision' using errcode='22023'; end if;
    if v_notional>9223372036854775807 then
      raise exception 'exchange_notional_overflow' using errcode='22003';
    end if;

    if p_side='buy' then
      v_buyer:=v_actor; v_seller:=v_counter.owner_user_id;
      v_buy_order:=v_order; v_sell_order:=v_counter.id;
    else
      v_buyer:=v_counter.owner_user_id; v_seller:=v_actor;
      v_buy_order:=v_counter.id; v_sell_order:=v_order;
    end if;
    select id into v_buyer_base from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_buyer and currency_code=v_market.base_currency_code and account_type='liability';
    select id into v_seller_base from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_seller and currency_code=v_market.base_currency_code and account_type='liability';
    select id into v_buyer_quote from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_buyer and currency_code=v_market.quote_currency_code and account_type='liability';
    select id into v_seller_quote from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_seller and currency_code=v_market.quote_currency_code and account_type='liability';

    v_trade:=gen_random_uuid();
    insert into rim_private.financial_transactions(
      actor_user_id,idempotency_key,request_hash,transaction_type,description
    ) values (
      v_actor,'exchange-'||v_trade::text,md5(concat_ws('|',v_trade::text,v_buy_order::text,v_sell_order::text,v_price::text,v_qty::text)),
      'exchange','Atomic RIM virtual-currency market settlement'
    ) returning id into v_tx;
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values
      (v_tx,v_seller_base,v_market.base_currency_code,'debit',v_qty),
      (v_tx,v_buyer_base,v_market.base_currency_code,'credit',v_qty),
      (v_tx,v_buyer_quote,v_market.quote_currency_code,'debit',v_notional::bigint),
      (v_tx,v_seller_quote,v_market.quote_currency_code,'credit',v_notional::bigint);
    update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;

    insert into rim_private.exchange_trades(
      id,market_id,buy_order_id,sell_order_id,buyer_user_id,seller_user_id,
      execution_price_minor_units,quantity_minor_units,quote_notional_minor_units,financial_transaction_id
    ) values(v_trade,p_market_id,v_buy_order,v_sell_order,v_buyer,v_seller,v_price,v_qty,v_notional::bigint,v_tx);

    v_remaining:=v_remaining-v_qty;
    update rim_private.exchange_orders set
      filled_quantity_minor_units=filled_quantity_minor_units+v_qty,
      status=case when filled_quantity_minor_units+v_qty=quantity_minor_units then 'filled'
        when filled_quantity_minor_units+v_qty>0 then 'partial' else 'open' end,
      updated_at=now()
      where id=v_counter.id;
    update rim_private.financial_holds set
      amount_minor_units=case when (select status from rim_private.exchange_orders where id=v_counter.id)='filled' then amount_minor_units
        when (select side from rim_private.exchange_orders where id=v_counter.id)='buy'
        then ceil((select limit_price_minor_units::numeric*(quantity_minor_units-filled_quantity_minor_units)/v_base_scale from rim_private.exchange_orders where id=v_counter.id))::bigint
        else (select quantity_minor_units-filled_quantity_minor_units from rim_private.exchange_orders where id=v_counter.id) end,
      status=case when (select status from rim_private.exchange_orders where id=v_counter.id)='filled' then 'captured' else 'active' end,
      updated_at=now()
      where id=v_counter.hold_id and status='active';

    update rim_private.exchange_orders set
      filled_quantity_minor_units=filled_quantity_minor_units+v_qty,
      status=case when filled_quantity_minor_units+v_qty=quantity_minor_units then 'filled'
        when filled_quantity_minor_units+v_qty>0 then 'partial' else 'open' end,
      updated_at=now()
      where id=v_order;
    update rim_private.financial_holds set
      amount_minor_units=case when v_remaining=0 then amount_minor_units when p_side='buy'
        then ceil(p_limit_price_minor_units::numeric*v_remaining::numeric/v_base_scale)::bigint else v_remaining end,
      status=case when v_remaining=0 then 'captured' else 'active' end,
      updated_at=now()
      where id=v_hold and status='active';
    v_fill_count:=v_fill_count+1;
    v_fills:=v_fills||jsonb_build_array(jsonb_build_object(
      'trade_id',v_trade,'price_minor_units',v_price,'quantity_minor_units',v_qty,
      'quote_notional_minor_units',v_notional::bigint
    ));
    if v_remaining=0 then exit; end if;
  end loop;

  select status into v_status from rim_private.exchange_orders where id=v_order;
  return jsonb_build_object('order_id',v_order,'status',v_status,
    'filled_quantity_minor_units',p_quantity_minor_units-v_remaining,
    'remaining_quantity_minor_units',v_remaining,'fill_count',v_fill_count,
    'fills',v_fills,'replayed',false);
end;
$$;

create or replace function public.rim_exchange_cancel_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_market uuid; v_hold uuid; v_updated integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select market_id into v_market from rim_private.exchange_orders
    where id=p_order_id and owner_user_id=v_actor;
  if v_market is null then return false; end if;
  perform 1 from rim_private.exchange_markets where id=v_market for update;
  select hold_id into v_hold from rim_private.exchange_orders
    where id=p_order_id and owner_user_id=v_actor and status in ('open','partial') for update;
  if v_hold is null then return false; end if;
  update rim_private.exchange_orders set status='cancelled',updated_at=now()
    where id=p_order_id and owner_user_id=v_actor and status in ('open','partial');
  get diagnostics v_updated=row_count;
  if v_updated=1 then
    update rim_private.financial_holds set status='released',updated_at=now()
      where id=v_hold and status='active';
  end if;
  return v_updated=1;
end;
$$;

revoke all on function public.rim_exchange_create_market(text,text) from public,anon,authenticated;
revoke all on function public.rim_exchange_list_markets() from public,anon,authenticated;
revoke all on function public.rim_exchange_order_book(uuid,integer) from public,anon,authenticated;
revoke all on function public.rim_exchange_my_orders(integer) from public,anon,authenticated;
revoke all on function public.rim_exchange_place_limit_order(uuid,text,bigint,bigint,text,timestamptz) from public,anon,authenticated;
revoke all on function public.rim_exchange_cancel_order(uuid) from public,anon,authenticated;
grant execute on function public.rim_exchange_create_market(text,text) to authenticated;
grant execute on function public.rim_exchange_list_markets() to authenticated;
grant execute on function public.rim_exchange_order_book(uuid,integer) to authenticated;
grant execute on function public.rim_exchange_my_orders(integer) to authenticated;
grant execute on function public.rim_exchange_place_limit_order(uuid,text,bigint,bigint,text,timestamptz) to authenticated;
grant execute on function public.rim_exchange_cancel_order(uuid) to authenticated;

commit;
