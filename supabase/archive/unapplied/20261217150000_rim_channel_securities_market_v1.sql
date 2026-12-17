-- RIM Channel Securities Market v1
-- Closed-loop virtual-currency securities only. This migration adds a separate
-- append-only securities-position journal and atomically couples each fill to
-- the existing cash Ledger. It does not represent real-world securities,
-- custody, deposits, withdrawals, payment rails or external settlement.

begin;

do $preflight$
begin
  if to_regclass('rim_private.financial_accounts') is null
     or to_regclass('rim_private.financial_entries') is null
     or to_regclass('rim_private.financial_transactions') is null
     or to_regclass('rim_private.financial_holds') is null
     or to_regclass('rim_private.financial_currencies') is null
     or to_regclass('public.channels') is null
     or to_regclass('public.app_user_roles') is null then
    raise exception 'rim_channel_securities_prerequisite_missing';
  end if;
end;
$preflight$;

create table rim_private.channel_securities (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete restrict,
  issuer_user_id uuid not null references auth.users(id) on delete restrict,
  instrument_type text not null check (instrument_type in ('equity','bond')),
  symbol text not null check (symbol ~ '^[A-Z][A-Z0-9._-]{1,14}$'),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  description text not null default '' check (char_length(description) <= 4000),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  total_units bigint not null check (total_units between 1 and 1000000000000),
  par_value_minor_units bigint check (par_value_minor_units is null or par_value_minor_units > 0),
  coupon_rate_bps integer,
  coupon_period_days integer,
  maturity_at timestamptz,
  status text not null default 'active' check (status in ('active','paused','matured','retired')),
  issue_idempotency_key text not null check (issue_idempotency_key ~ '^[A-Za-z0-9._:-]{8,160}$'),
  issue_request_hash text not null check (issue_request_hash ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint channel_security_bond_terms check (
    (instrument_type='equity' and coupon_rate_bps is null and coupon_period_days is null and maturity_at is null)
    or
    (instrument_type='bond' and coupon_rate_bps between 1 and 50000
      and coupon_period_days in (30,90,180,365) and maturity_at is not null)
  ),
  constraint channel_security_issuer_idempotency_unique unique(issuer_user_id,issue_idempotency_key)
);
create unique index channel_securities_symbol_uq on rim_private.channel_securities(lower(symbol));
create index channel_securities_channel_idx on rim_private.channel_securities(channel_id,status,created_at desc);

create table rim_private.security_markets (
  id uuid primary key default gen_random_uuid(),
  instrument_id uuid not null unique references rim_private.channel_securities(id) on delete restrict,
  quote_currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  status text not null default 'active' check (status in ('active','paused','retired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index security_markets_status_idx on rim_private.security_markets(status,created_at desc);

create table rim_private.security_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('user','clearing')),
  owner_id uuid not null,
  instrument_id uuid not null references rim_private.channel_securities(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint security_account_owner_instrument_unique unique(owner_type,owner_id,instrument_id),
  constraint security_clearing_owner_guard check (owner_type<>'clearing' or owner_id='00000000-0000-0000-0000-000000000001'::uuid)
);
create index security_accounts_owner_idx on rim_private.security_accounts(owner_type,owner_id,instrument_id);

create table rim_private.security_transactions (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  transaction_type text not null check (transaction_type in ('issuance','trade','adjustment')),
  status text not null default 'pending' check (status in ('pending','posted')),
  reference text,
  description text not null default '' check (char_length(description)<=500),
  created_at timestamptz not null default now(),
  posted_at timestamptz,
  constraint security_transaction_actor_idempotency_unique unique(actor_user_id,idempotency_key),
  constraint security_transaction_posted_timestamp check ((status='pending' and posted_at is null) or (status='posted' and posted_at is not null))
);
create index security_transactions_actor_created_idx on rim_private.security_transactions(actor_user_id,created_at desc);

create table rim_private.security_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null references rim_private.security_transactions(id) on delete restrict,
  account_id uuid not null references rim_private.security_accounts(id) on delete restrict,
  instrument_id uuid not null references rim_private.channel_securities(id) on delete restrict,
  side text not null check (side in ('debit','credit')),
  quantity_units bigint not null check (quantity_units>0),
  created_at timestamptz not null default now()
);
create index security_entries_account_idx on rim_private.security_entries(account_id,instrument_id,id);
create index security_entries_transaction_idx on rim_private.security_entries(transaction_id,id);

create table rim_private.security_holds (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references rim_private.security_accounts(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  quantity_units bigint not null check (quantity_units>0),
  status text not null default 'active' check (status in ('active','released','captured','expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint security_holds_actor_idempotency_unique unique(actor_user_id,idempotency_key)
);
create index security_holds_account_active_idx on rim_private.security_holds(account_id,expires_at) where status='active';

create table rim_private.security_orders (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references rim_private.security_markets(id) on delete restrict,
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  side text not null check (side in ('buy','sell')),
  limit_price_minor_units bigint not null check (limit_price_minor_units>0),
  quantity_units bigint not null check (quantity_units>0),
  filled_quantity_units bigint not null default 0 check (filled_quantity_units>=0 and filled_quantity_units<=quantity_units),
  status text not null default 'open' check (status in ('open','partial','filled','cancelled','expired')),
  cash_hold_id uuid unique references rim_private.financial_holds(id) on delete restrict,
  security_hold_id uuid unique references rim_private.security_holds(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,160}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint security_order_owner_idempotency_unique unique(owner_user_id,idempotency_key),
  constraint security_order_hold_side_guard check (
    (side='buy' and cash_hold_id is not null and security_hold_id is null)
    or (side='sell' and security_hold_id is not null and cash_hold_id is null)
  ),
  constraint security_order_state_consistent check (
    (status='open' and filled_quantity_units=0)
    or (status='partial' and filled_quantity_units>0 and filled_quantity_units<quantity_units)
    or (status='filled' and filled_quantity_units=quantity_units)
    or status in ('cancelled','expired')
  )
);
create index security_orders_buy_book_idx on rim_private.security_orders(market_id,limit_price_minor_units desc,created_at,id)
  where side='buy' and status in ('open','partial');
create index security_orders_sell_book_idx on rim_private.security_orders(market_id,limit_price_minor_units,created_at,id)
  where side='sell' and status in ('open','partial');
create index security_orders_owner_idx on rim_private.security_orders(owner_user_id,created_at desc,id desc);

create table rim_private.security_trades (
  id uuid primary key default gen_random_uuid(),
  market_id uuid not null references rim_private.security_markets(id) on delete restrict,
  buy_order_id uuid not null references rim_private.security_orders(id) on delete restrict,
  sell_order_id uuid not null references rim_private.security_orders(id) on delete restrict,
  buyer_user_id uuid not null references auth.users(id) on delete restrict,
  seller_user_id uuid not null references auth.users(id) on delete restrict,
  execution_price_minor_units bigint not null check (execution_price_minor_units>0),
  quantity_units bigint not null check (quantity_units>0),
  quote_notional_minor_units bigint not null check (quote_notional_minor_units>0),
  financial_transaction_id uuid not null unique references rim_private.financial_transactions(id) on delete restrict,
  security_transaction_id uuid not null unique references rim_private.security_transactions(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  constraint security_trade_distinct_parties check (buyer_user_id<>seller_user_id)
);
create index security_trades_market_created_idx on rim_private.security_trades(market_id,created_at desc,id desc);

create table rim_private.security_quotes (
  market_id uuid primary key references rim_private.security_markets(id) on delete restrict,
  initial_price_minor_units bigint not null check (initial_price_minor_units>0),
  last_price_minor_units bigint not null check (last_price_minor_units>0),
  last_trade_at timestamptz,
  last_trade_id uuid,
  updated_at timestamptz not null default now()
);

create table public.rim_security_quote_ticks (
  id bigint generated always as identity primary key,
  market_id uuid not null,
  instrument_id uuid not null,
  trade_id uuid not null,
  price_minor_units bigint not null check (price_minor_units>0),
  quantity_units bigint not null check (quantity_units>0),
  created_at timestamptz not null default clock_timestamp()
);
create index rim_security_quote_ticks_market_created_idx on public.rim_security_quote_ticks(market_id,created_at desc,id desc);
alter table public.rim_security_quote_ticks enable row level security;
revoke all on public.rim_security_quote_ticks from public,anon,authenticated;
grant select on public.rim_security_quote_ticks to authenticated;
create policy rim_security_quote_ticks_authenticated_read on public.rim_security_quote_ticks
  for select to authenticated using (true);

alter table rim_private.channel_securities enable row level security;
alter table rim_private.security_markets enable row level security;
alter table rim_private.security_accounts enable row level security;
alter table rim_private.security_transactions enable row level security;
alter table rim_private.security_entries enable row level security;
alter table rim_private.security_holds enable row level security;
alter table rim_private.security_orders enable row level security;
alter table rim_private.security_trades enable row level security;
alter table rim_private.security_quotes enable row level security;

revoke all on all tables in schema rim_private from public,anon,authenticated;
revoke all on all sequences in schema rim_private from public,anon,authenticated;
grant select,insert,update,delete on all tables in schema rim_private to service_role;
grant usage,select on all sequences in schema rim_private to service_role;

create or replace function rim_private.guard_security_entry()
returns trigger language plpgsql security invoker
set search_path=pg_catalog,rim_private
as $$
declare v_status text; v_instrument uuid;
begin
  if tg_op<>'INSERT' then
    raise exception 'security_entries_are_append_only' using errcode='55000';
  end if;
  select status into v_status from rim_private.security_transactions where id=new.transaction_id;
  if v_status is distinct from 'pending' then
    raise exception 'security_entry_requires_pending_transaction' using errcode='23514';
  end if;
  select instrument_id into v_instrument from rim_private.security_accounts where id=new.account_id;
  if v_instrument is distinct from new.instrument_id then
    raise exception 'security_entry_instrument_mismatch' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger security_entries_append_only before insert or update or delete on rim_private.security_entries
for each row execute function rim_private.guard_security_entry();

create or replace function rim_private.assert_security_transaction_balanced()
returns trigger language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare v_groups bigint; v_bad bigint; v_negative bigint;
begin
  if new.status<>'posted' then return null; end if;
  select count(*),count(*) filter(where debit_total<>credit_total or debit_total=0)
    into v_groups,v_bad
  from (
    select instrument_id,
      coalesce(sum(quantity_units) filter(where side='debit'),0)::numeric debit_total,
      coalesce(sum(quantity_units) filter(where side='credit'),0)::numeric credit_total
    from rim_private.security_entries where transaction_id=new.id group by instrument_id
  ) balances;
  if v_groups<1 or v_bad>0 then
    raise exception 'security_transaction_not_balanced' using errcode='23514';
  end if;
  select count(*) into v_negative
  from rim_private.security_accounts a
  join (
    select account_id,sum(case when side='credit' then quantity_units else -quantity_units end)::numeric balance
    from rim_private.security_entries group by account_id
  ) b on b.account_id=a.id
  where a.owner_type='user' and b.balance<0
    and a.id in (select account_id from rim_private.security_entries where transaction_id=new.id);
  if v_negative>0 then
    raise exception 'security_position_cannot_be_negative' using errcode='23514';
  end if;
  return null;
end;
$$;
create constraint trigger security_transaction_balanced_deferred
after insert or update on rim_private.security_transactions
deferrable initially deferred for each row
execute function rim_private.assert_security_transaction_balanced();
revoke all on function rim_private.assert_security_transaction_balanced() from public,anon,authenticated;

create or replace function rim_private.guard_security_trade()
returns trigger language plpgsql security invoker
set search_path=pg_catalog,rim_private
as $$
begin
  raise exception 'security_trades_are_append_only' using errcode='55000';
end;
$$;
create trigger security_trades_append_only before update or delete on rim_private.security_trades
for each row execute function rim_private.guard_security_trade();

create or replace function rim_private.guard_security_quote_tick()
returns trigger language plpgsql security invoker
set search_path=pg_catalog,public
as $$
begin
  if tg_op<>'INSERT' then raise exception 'security_quote_ticks_are_append_only' using errcode='55000'; end if;
  return new;
end;
$$;
create trigger security_quote_ticks_append_only before update or delete on public.rim_security_quote_ticks
for each row execute function rim_private.guard_security_quote_tick();

create or replace function rim_private.refresh_security_order_holds(p_order_id uuid)
returns void language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare v_order rim_private.security_orders%rowtype; v_remaining bigint; v_reserve numeric;
begin
  select * into v_order from rim_private.security_orders where id=p_order_id;
  if not found then return; end if;
  v_remaining:=v_order.quantity_units-v_order.filled_quantity_units;
  if v_order.side='buy' then
    v_reserve:=v_order.limit_price_minor_units::numeric*v_remaining::numeric;
    update rim_private.financial_holds h
      set amount_minor_units=case when v_remaining=0 then h.amount_minor_units else v_reserve::bigint end,
          status=case when v_remaining=0 then 'captured' else 'active' end,updated_at=now()
    where h.id=v_order.cash_hold_id and h.status='active';
  else
    update rim_private.security_holds h
      set quantity_units=case when v_remaining=0 then h.quantity_units else v_remaining end,
          status=case when v_remaining=0 then 'captured' else 'active' end,updated_at=now()
    where h.id=v_order.security_hold_id and h.status='active';
  end if;
end;
$$;
revoke all on function rim_private.refresh_security_order_holds(uuid) from public,anon,authenticated;

create or replace function rim_private.expire_channel_security_orders(p_market_id uuid)
returns integer language plpgsql security definer
set search_path=pg_catalog,rim_private
as $$
declare v_count integer:=0; v_row record;
begin
  for v_row in
    update rim_private.security_orders
      set status='expired',updated_at=now()
    where (p_market_id is null or market_id=p_market_id)
      and status in ('open','partial') and expires_at<=clock_timestamp()
    returning id,cash_hold_id,security_hold_id
  loop
    if v_row.cash_hold_id is not null then
      update rim_private.financial_holds set status='expired',updated_at=now()
        where id=v_row.cash_hold_id and status='active';
    end if;
    if v_row.security_hold_id is not null then
      update rim_private.security_holds set status='expired',updated_at=now()
        where id=v_row.security_hold_id and status='active';
    end if;
    v_count:=v_count+1;
  end loop;
  return v_count;
end;
$$;
revoke all on function rim_private.expire_channel_security_orders(uuid) from public,anon,authenticated;

create or replace function public.rim_security_issue_instrument(
  p_channel_id uuid,
  p_instrument_type text,
  p_symbol text,
  p_name text,
  p_description text,
  p_currency_code text,
  p_total_units bigint,
  p_initial_price_minor_units bigint,
  p_par_value_minor_units bigint,
  p_coupon_rate_bps integer,
  p_coupon_period_days integer,
  p_maturity_at timestamptz,
  p_idempotency_key text
)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_is_admin boolean; v_channel_owner uuid;
  v_hash text; v_existing rim_private.channel_securities%rowtype;
  v_instrument uuid; v_market uuid; v_account uuid; v_clearing uuid; v_tx uuid;
  v_currency rim_private.financial_currencies%rowtype;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_channel_id is null or p_instrument_type not in ('equity','bond')
     or p_symbol is null or p_symbol !~ '^[A-Z][A-Z0-9._-]{1,14}$'
     or p_name is null or char_length(btrim(p_name)) not between 2 and 100
     or p_description is null or char_length(p_description)>4000
     or p_currency_code is null or p_total_units is null or p_total_units not between 1 and 1000000000000
     or p_initial_price_minor_units is null or p_initial_price_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_security_issuance' using errcode='22023';
  end if;
  if p_instrument_type='equity' and (p_coupon_rate_bps is not null or p_coupon_period_days is not null or p_maturity_at is not null) then
    raise exception 'equity_cannot_have_bond_coupon_terms' using errcode='22023';
  end if;
  if p_instrument_type='bond' and (p_coupon_rate_bps is null or p_coupon_rate_bps not between 1 and 50000
     or p_coupon_period_days not in (30,90,180,365) or p_maturity_at is null or p_maturity_at<=now()
     or coalesce(p_par_value_minor_units,0)<=0) then
    raise exception 'invalid_bond_terms' using errcode='22023';
  end if;
  select owner_id into v_channel_owner from public.channels where id=p_channel_id for update;
  if not found then raise exception 'channel_not_found' using errcode='P0002'; end if;
  select exists(select 1 from public.app_user_roles where user_id=v_actor and role in ('admin','superadmin'))
    into v_is_admin;
  if v_channel_owner<>v_actor and not v_is_admin then
    raise exception 'channel_security_issuer_forbidden' using errcode='42501';
  end if;
  select * into v_currency from rim_private.financial_currencies
    where currency_code=p_currency_code and status='active' and allow_transfers for share;
  if not found then raise exception 'security_quote_currency_unavailable' using errcode='22023'; end if;
  v_hash:=md5(concat_ws('|',p_channel_id::text,p_instrument_type,p_symbol,p_name,p_description,p_currency_code,
    p_total_units::text,p_initial_price_minor_units::text,coalesce(p_par_value_minor_units::text,''),
    coalesce(p_coupon_rate_bps::text,''),coalesce(p_coupon_period_days::text,''),coalesce(p_maturity_at::text,'')));
  select * into v_existing from rim_private.channel_securities
    where issuer_user_id=v_actor and issue_idempotency_key=p_idempotency_key;
  if found then
    if v_existing.issue_request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return v_existing.id;
  end if;
  insert into rim_private.channel_securities(
    channel_id,issuer_user_id,instrument_type,symbol,name,description,currency_code,total_units,
    par_value_minor_units,coupon_rate_bps,coupon_period_days,maturity_at,
    issue_idempotency_key,issue_request_hash
  ) values (
    p_channel_id,v_channel_owner,p_instrument_type,p_symbol,p_name,btrim(p_description),p_currency_code,p_total_units,
    p_par_value_minor_units,p_coupon_rate_bps,p_coupon_period_days,p_maturity_at,p_idempotency_key,v_hash
  ) returning id into v_instrument;
  insert into rim_private.security_markets(instrument_id,quote_currency_code)
    values(v_instrument,p_currency_code) returning id into v_market;
  insert into rim_private.security_accounts(owner_type,owner_id,instrument_id)
    values('clearing','00000000-0000-0000-0000-000000000001'::uuid,v_instrument)
    on conflict(owner_type,owner_id,instrument_id) do update set owner_id=excluded.owner_id
    returning id into v_clearing;
  insert into rim_private.security_accounts(owner_type,owner_id,instrument_id)
    values('user',v_channel_owner,v_instrument)
    on conflict(owner_type,owner_id,instrument_id) do update set owner_id=excluded.owner_id
    returning id into v_account;
  insert into rim_private.security_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,reference,description)
    values(v_actor,'issue-'||p_idempotency_key,v_hash,'issuance',v_instrument::text,'Initial channel security issuance')
    returning id into v_tx;
  insert into rim_private.security_entries(transaction_id,account_id,instrument_id,side,quantity_units)
    values(v_tx,v_clearing,v_instrument,'debit',p_total_units),
          (v_tx,v_account,v_instrument,'credit',p_total_units);
  update rim_private.security_transactions set status='posted',posted_at=now() where id=v_tx;
  insert into rim_private.security_quotes(market_id,initial_price_minor_units,last_price_minor_units)
    values(v_market,p_initial_price_minor_units,p_initial_price_minor_units);
  return v_instrument;
end;
$$;

create or replace function public.rim_security_place_limit_order(
  p_market_id uuid,p_side text,p_limit_price_minor_units bigint,p_quantity_units bigint,
  p_idempotency_key text,p_expires_at timestamptz default null
)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_market rim_private.security_markets%rowtype;
  v_instrument rim_private.channel_securities%rowtype;
  v_existing rim_private.security_orders%rowtype; v_hash text; v_expiry timestamptz;
  v_candidate_owners uuid[]:='{}'::uuid[]; v_account uuid; v_security_account uuid;
  v_balance numeric; v_reserved numeric; v_reserve numeric; v_cash_hold uuid; v_security_hold uuid;
  v_order uuid; v_counter rim_private.security_orders%rowtype; v_remaining bigint;
  v_qty bigint; v_price bigint; v_notional numeric; v_buy_order uuid; v_sell_order uuid;
  v_buyer uuid; v_seller uuid; v_buyer_cash uuid; v_seller_cash uuid;
  v_buyer_security uuid; v_seller_security uuid; v_fin_tx uuid; v_sec_tx uuid; v_trade uuid;
  v_fill_count integer:=0; v_fills jsonb:='[]'::jsonb; v_status text; v_buyer_remaining bigint; v_seller_remaining bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_side not in ('buy','sell') or p_limit_price_minor_units is null or p_limit_price_minor_units<=0
     or p_quantity_units is null or p_quantity_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$'
     or (p_expires_at is not null and (p_expires_at<=clock_timestamp() or p_expires_at>clock_timestamp()+interval '30 days')) then
    raise exception 'invalid_security_order' using errcode='22023';
  end if;
  v_expiry:=coalesce(p_expires_at,clock_timestamp()+interval '30 days');
  v_hash:=md5(concat_ws('|','security-limit',p_market_id::text,p_side,p_limit_price_minor_units::text,p_quantity_units::text,coalesce(p_expires_at::text,'default-30d')));
  select * into v_market from rim_private.security_markets where id=p_market_id for update;
  if not found then raise exception 'security_market_not_found' using errcode='P0002'; end if;
  if v_market.status<>'active' then raise exception 'security_market_not_active' using errcode='55000'; end if;
  select * into v_instrument from rim_private.channel_securities where id=v_market.instrument_id;
  if v_instrument.status<>'active' or (v_instrument.instrument_type='bond' and v_instrument.maturity_at<=now()) then
    raise exception 'security_instrument_not_tradable' using errcode='55000';
  end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code=v_market.quote_currency_code and status='active' and allow_transfers) then
    raise exception 'security_quote_currency_unavailable' using errcode='55000';
  end if;
  perform rim_private.expire_channel_security_orders(p_market_id);
  select * into v_existing from rim_private.security_orders where owner_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('order_id',v_existing.id,'status',v_existing.status,
      'filled_quantity_units',v_existing.filled_quantity_units,'replayed',true);
  end if;
  if p_side='buy' then
    select coalesce(array_agg(distinct owner_user_id),'{}'::uuid[]) into v_candidate_owners
    from rim_private.security_orders where market_id=p_market_id and side='sell'
      and status in ('open','partial') and expires_at>clock_timestamp()
      and limit_price_minor_units<=p_limit_price_minor_units;
  else
    select coalesce(array_agg(distinct owner_user_id),'{}'::uuid[]) into v_candidate_owners
    from rim_private.security_orders where market_id=p_market_id and side='buy'
      and status in ('open','partial') and expires_at>clock_timestamp()
      and limit_price_minor_units>=p_limit_price_minor_units;
  end if;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    select 'user',u.user_id,v_market.quote_currency_code,'liability'
    from unnest(array_append(v_candidate_owners,v_actor)) u(user_id)
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.security_accounts(owner_type,owner_id,instrument_id)
    select 'user',u.user_id,v_instrument.id
    from unnest(array_append(v_candidate_owners,v_actor)) u(user_id)
    on conflict(owner_type,owner_id,instrument_id) do nothing;
  perform id from rim_private.financial_accounts
    where owner_type='user' and owner_id=any(array_append(v_candidate_owners,v_actor))
      and currency_code=v_market.quote_currency_code and account_type='liability'
    order by id for update;
  perform id from rim_private.security_accounts
    where owner_type='user' and owner_id=any(array_append(v_candidate_owners,v_actor))
      and instrument_id=v_instrument.id order by id for update;
  select id into v_account from rim_private.financial_accounts
    where owner_type='user' and owner_id=v_actor and currency_code=v_market.quote_currency_code and account_type='liability';
  select id into v_security_account from rim_private.security_accounts
    where owner_type='user' and owner_id=v_actor and instrument_id=v_instrument.id;
  if not exists(select 1 from rim_private.financial_accounts where id=v_account and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;
  if p_side='buy' then
    v_reserve:=p_limit_price_minor_units::numeric*p_quantity_units::numeric;
    if v_reserve>9223372036854775807 then raise exception 'security_order_reserve_overflow' using errcode='22003'; end if;
    select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
      into v_balance from rim_private.financial_entries where account_id=v_account;
    select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
      where account_id=v_account and status='active' and expires_at>clock_timestamp();
    if v_balance-v_reserved<v_reserve then raise exception 'insufficient_available_balance' using errcode='23514'; end if;
    insert into rim_private.financial_holds(account_id,actor_user_id,idempotency_key,request_hash,amount_minor_units,expires_at)
      values(v_account,v_actor,'sec-'||p_idempotency_key,v_hash,v_reserve::bigint,v_expiry) returning id into v_cash_hold;
  else
    select coalesce(sum(case when e.side='credit' then e.quantity_units else -e.quantity_units end),0)
      into v_balance from rim_private.security_entries e where e.account_id=v_security_account;
    select coalesce(sum(h.quantity_units),0) into v_reserved from rim_private.security_holds h
      where h.account_id=v_security_account and h.status='active' and h.expires_at>clock_timestamp();
    if v_balance-v_reserved<p_quantity_units then raise exception 'insufficient_available_security_units' using errcode='23514'; end if;
    insert into rim_private.security_holds(account_id,actor_user_id,idempotency_key,request_hash,quantity_units,expires_at)
      values(v_security_account,v_actor,'sec-'||p_idempotency_key,v_hash,p_quantity_units,v_expiry) returning id into v_security_hold;
  end if;
  insert into rim_private.security_orders(market_id,owner_user_id,side,limit_price_minor_units,quantity_units,
    cash_hold_id,security_hold_id,idempotency_key,request_hash,expires_at)
    values(p_market_id,v_actor,p_side,p_limit_price_minor_units,p_quantity_units,
      v_cash_hold,v_security_hold,p_idempotency_key,v_hash,v_expiry) returning id into v_order;
  v_remaining:=p_quantity_units;
  loop
    if p_side='buy' then
      select * into v_counter from rim_private.security_orders
      where market_id=p_market_id and side='sell' and status in ('open','partial')
        and expires_at>clock_timestamp() and limit_price_minor_units<=p_limit_price_minor_units
        and quantity_units>filled_quantity_units
      order by limit_price_minor_units asc,created_at asc,id asc limit 1 for update;
    else
      select * into v_counter from rim_private.security_orders
      where market_id=p_market_id and side='buy' and status in ('open','partial')
        and expires_at>clock_timestamp() and limit_price_minor_units>=p_limit_price_minor_units
        and quantity_units>filled_quantity_units
      order by limit_price_minor_units desc,created_at asc,id asc limit 1 for update;
    end if;
    if not found or v_remaining=0 then exit; end if;
    if v_counter.owner_user_id=v_actor then
      update rim_private.security_orders set status='cancelled',updated_at=now() where id=v_order;
      if v_cash_hold is not null then update rim_private.financial_holds set status='released',updated_at=now() where id=v_cash_hold and status='active'; end if;
      if v_security_hold is not null then update rim_private.security_holds set status='released',updated_at=now() where id=v_security_hold and status='active'; end if;
      return jsonb_build_object('order_id',v_order,'status','cancelled',
        'filled_quantity_units',p_quantity_units-v_remaining,'self_trade_prevented',true,
        'replayed',false,'fill_count',v_fill_count,'fills',v_fills);
    end if;
    v_qty:=least(v_remaining,v_counter.quantity_units-v_counter.filled_quantity_units);
    -- Execute at the resting order's price (price-time priority).
    v_price:=v_counter.limit_price_minor_units;
    v_notional:=v_price::numeric*v_qty::numeric;
    if v_notional<=0 or v_notional>9223372036854775807 then
      raise exception 'security_trade_notional_overflow' using errcode='22003';
    end if;
    if p_side='buy' then
      v_buyer:=v_actor; v_seller:=v_counter.owner_user_id; v_buy_order:=v_order; v_sell_order:=v_counter.id;
    else
      v_buyer:=v_counter.owner_user_id; v_seller:=v_actor; v_buy_order:=v_counter.id; v_sell_order:=v_order;
    end if;
    select id into v_buyer_cash from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_buyer and currency_code=v_market.quote_currency_code and account_type='liability';
    select id into v_seller_cash from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_seller and currency_code=v_market.quote_currency_code and account_type='liability';
    select id into v_buyer_security from rim_private.security_accounts
      where owner_type='user' and owner_id=v_buyer and instrument_id=v_instrument.id;
    select id into v_seller_security from rim_private.security_accounts
      where owner_type='user' and owner_id=v_seller and instrument_id=v_instrument.id;
    if not exists(select 1 from rim_private.financial_accounts where id in (v_buyer_cash,v_seller_cash) and status='active' group by currency_code having count(*)=2) then
      raise exception 'financial_account_not_active' using errcode='55000';
    end if;
    v_trade:=gen_random_uuid();
    insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
      values(v_actor,'sec-trade-'||v_trade::text,
        md5(concat_ws('|',v_trade::text,v_buy_order::text,v_sell_order::text,v_price::text,v_qty::text)),
        'exchange','Atomic channel security trade cash settlement') returning id into v_fin_tx;
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_fin_tx,v_buyer_cash,v_market.quote_currency_code,'debit',v_notional::bigint),
            (v_fin_tx,v_seller_cash,v_market.quote_currency_code,'credit',v_notional::bigint);
    update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_fin_tx;

    insert into rim_private.security_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,reference,description)
      values(v_actor,'sec-trade-'||v_trade::text,
        md5(concat_ws('|',v_trade::text,v_buy_order::text,v_sell_order::text,v_qty::text)),
        'trade',v_trade::text,'Atomic channel security position settlement') returning id into v_sec_tx;
    insert into rim_private.security_entries(transaction_id,account_id,instrument_id,side,quantity_units)
      values(v_sec_tx,v_seller_security,v_instrument.id,'debit',v_qty),
            (v_sec_tx,v_buyer_security,v_instrument.id,'credit',v_qty);
    update rim_private.security_transactions set status='posted',posted_at=now() where id=v_sec_tx;

    insert into rim_private.security_trades(market_id,buy_order_id,sell_order_id,buyer_user_id,seller_user_id,
      execution_price_minor_units,quantity_units,quote_notional_minor_units,financial_transaction_id,security_transaction_id)
      values(p_market_id,v_buy_order,v_sell_order,v_buyer,v_seller,v_price,v_qty,v_notional::bigint,v_fin_tx,v_sec_tx);

    update rim_private.security_orders set filled_quantity_units=filled_quantity_units+v_qty,
      status=case when filled_quantity_units+v_qty=quantity_units then 'filled' else 'partial' end,updated_at=now()
      where id in (v_order,v_counter.id);
    select quantity_units-filled_quantity_units into v_buyer_remaining from rim_private.security_orders where id=v_buy_order;
    select quantity_units-filled_quantity_units into v_seller_remaining from rim_private.security_orders where id=v_sell_order;
    perform rim_private.refresh_security_order_holds(v_buy_order);
    perform rim_private.refresh_security_order_holds(v_sell_order);
    update rim_private.security_quotes set last_price_minor_units=v_price,last_trade_at=clock_timestamp(),
      last_trade_id=v_trade,updated_at=now() where market_id=p_market_id;
    insert into public.rim_security_quote_ticks(market_id,instrument_id,trade_id,price_minor_units,quantity_units)
      values(p_market_id,v_instrument.id,v_trade,v_price,v_qty);
    v_remaining:=v_remaining-v_qty;
    v_fill_count:=v_fill_count+1;
    v_fills:=v_fills||jsonb_build_array(jsonb_build_object('trade_id',v_trade,'price_minor_units',v_price,
      'quantity_units',v_qty,'quote_notional_minor_units',v_notional::bigint,'counter_order_id',v_counter.id));
  end loop;
  select status into v_status from rim_private.security_orders where id=v_order;
  return jsonb_build_object('order_id',v_order,'status',v_status,
    'filled_quantity_units',p_quantity_units-v_remaining,'remaining_quantity_units',v_remaining,
    'replayed',false,'fill_count',v_fill_count,'fills',v_fills);
end;
$$;

create or replace function public.rim_security_cancel_order(p_order_id uuid)
returns boolean language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_actor uuid:=auth.uid(); v_market uuid; v_order rim_private.security_orders%rowtype; v_updated integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  select market_id into v_market from rim_private.security_orders where id=p_order_id and owner_user_id=v_actor;
  if v_market is null then return false; end if;
  perform 1 from rim_private.security_markets where id=v_market for update;
  select * into v_order from rim_private.security_orders
    where id=p_order_id and owner_user_id=v_actor and status in ('open','partial') for update;
  if not found then return false; end if;
  update rim_private.security_orders set status='cancelled',updated_at=now() where id=p_order_id;
  get diagnostics v_updated=row_count;
  if v_updated=1 then
    if v_order.cash_hold_id is not null then update rim_private.financial_holds set status='released',updated_at=now() where id=v_order.cash_hold_id and status='active'; end if;
    if v_order.security_hold_id is not null then update rim_private.security_holds set status='released',updated_at=now() where id=v_order.security_hold_id and status='active'; end if;
  end if;
  return v_updated=1;
end;
$$;

create or replace function public.rim_security_my_channels()
returns table(channel_id uuid,channel_title text,created_at timestamptz)
language sql stable security definer
set search_path=pg_catalog,public,auth
as $$
  select c.id,c.title,c.created_at
  from public.channels c
  where c.owner_id=auth.uid()
  order by c.created_at desc,c.id
$$;

create or replace function public.rim_security_list_markets()
returns table(market_id uuid,instrument_id uuid,channel_id uuid,channel_title text,instrument_type text,
  symbol text,instrument_name text,currency_code text,currency_name text,currency_symbol text,currency_fraction_digits smallint,
  initial_price_minor_units bigint,last_price_minor_units bigint,last_trade_at timestamptz,market_status text,
  par_value_minor_units bigint,coupon_rate_bps integer,coupon_period_days integer,maturity_at timestamptz)
language sql stable security definer
set search_path=pg_catalog,public,auth,rim_private
as $$
  select m.id,i.id,i.channel_id,c.title,i.instrument_type,i.symbol,i.name,m.quote_currency_code,fc.name,fc.symbol,fc.fraction_digits,
    q.initial_price_minor_units,q.last_price_minor_units,q.last_trade_at,m.status,
    i.par_value_minor_units,i.coupon_rate_bps,i.coupon_period_days,i.maturity_at
  from rim_private.security_markets m
  join rim_private.channel_securities i on i.id=m.instrument_id
  join public.channels c on c.id=i.channel_id
  join rim_private.financial_currencies fc on fc.currency_code=m.quote_currency_code
  join rim_private.security_quotes q on q.market_id=m.id
  where auth.uid() is not null and m.status in ('active','paused') and i.status in ('active','paused')
  order by m.created_at desc,m.id
$$;

create or replace function public.rim_security_market_snapshot(p_market_id uuid,p_depth integer default 20)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare v_market rim_private.security_markets%rowtype; v_bids jsonb; v_asks jsonb; v_trades jsonb; v_quote rim_private.security_quotes%rowtype;
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_depth is null or p_depth not between 1 and 50 then raise exception 'invalid_security_book_depth' using errcode='22023'; end if;
  select * into v_market from rim_private.security_markets where id=p_market_id;
  if not found then raise exception 'security_market_not_found' using errcode='P0002'; end if;
  perform rim_private.expire_channel_security_orders(p_market_id);
  select * into v_quote from rim_private.security_quotes where market_id=p_market_id;
  select coalesce(jsonb_agg(jsonb_build_object('price_minor_units',x.price,'quantity_units',x.quantity,'order_count',x.orders) order by x.price desc),'[]'::jsonb)
    into v_bids from (
      select limit_price_minor_units price,sum(quantity_units-filled_quantity_units)::bigint quantity,count(*)::integer orders
      from rim_private.security_orders where market_id=p_market_id and side='buy' and status in ('open','partial')
        and expires_at>clock_timestamp() group by limit_price_minor_units
      order by limit_price_minor_units desc limit p_depth
    ) x;
  select coalesce(jsonb_agg(jsonb_build_object('price_minor_units',x.price,'quantity_units',x.quantity,'order_count',x.orders) order by x.price asc),'[]'::jsonb)
    into v_asks from (
      select limit_price_minor_units price,sum(quantity_units-filled_quantity_units)::bigint quantity,count(*)::integer orders
      from rim_private.security_orders where market_id=p_market_id and side='sell' and status in ('open','partial')
        and expires_at>clock_timestamp() group by limit_price_minor_units
      order by limit_price_minor_units asc limit p_depth
    ) x;
  select coalesce(jsonb_agg(jsonb_build_object('trade_id',t.id,'price_minor_units',t.execution_price_minor_units,
    'quantity_units',t.quantity_units,'quote_notional_minor_units',t.quote_notional_minor_units,'created_at',t.created_at)
    order by t.created_at desc,t.id desc),'[]'::jsonb)
    into v_trades from (
      select * from rim_private.security_trades where market_id=p_market_id
      order by created_at desc,id desc limit 30
    ) t;
  return jsonb_build_object('market_id',v_market.id,'instrument_id',v_market.instrument_id,
    'quote_currency_code',v_market.quote_currency_code,'status',v_market.status,
    'initial_price_minor_units',v_quote.initial_price_minor_units,'last_price_minor_units',v_quote.last_price_minor_units,
    'last_trade_at',v_quote.last_trade_at,'bids',v_bids,'asks',v_asks,'recent_trades',v_trades);
end;
$$;

create or replace function public.rim_security_my_positions(p_limit integer default 50)
returns table(instrument_id uuid,channel_id uuid,channel_title text,instrument_type text,symbol text,
  instrument_name text,currency_code text,quantity_units bigint,reserved_units bigint,available_units bigint)
language plpgsql stable security definer
set search_path=pg_catalog,public,auth,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_limit is null or p_limit not between 1 and 100 then raise exception 'invalid_security_position_limit' using errcode='22023'; end if;
  return query
    select i.id,i.channel_id,c.title,i.instrument_type,i.symbol,i.name,i.currency_code,
      coalesce(b.balance,0)::bigint,coalesce(h.reserved,0)::bigint,
      (coalesce(b.balance,0)-coalesce(h.reserved,0))::bigint
    from rim_private.security_accounts a
    join rim_private.channel_securities i on i.id=a.instrument_id
    join public.channels c on c.id=i.channel_id
    left join lateral (
      select coalesce(sum(case when e.side='credit' then e.quantity_units else -e.quantity_units end),0)::numeric balance
      from rim_private.security_entries e where e.account_id=a.id
    ) b on true
    left join lateral (
      select coalesce(sum(x.quantity_units),0)::numeric reserved from rim_private.security_holds x
      where x.account_id=a.id and x.status='active' and x.expires_at>clock_timestamp()
    ) h on true
    where a.owner_type='user' and a.owner_id=v_actor and coalesce(b.balance,0)>0
    order by i.created_at desc,i.id limit p_limit;
end;
$$;

create or replace function public.rim_security_my_orders(p_limit integer default 50)
returns table(order_id uuid,market_id uuid,instrument_id uuid,symbol text,side text,limit_price_minor_units bigint,
  quantity_units bigint,filled_quantity_units bigint,remaining_quantity_units bigint,order_status text,
  created_at timestamptz,expires_at timestamptz)
language sql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
  select o.id,o.market_id,m.instrument_id,i.symbol,o.side,o.limit_price_minor_units,o.quantity_units,
    o.filled_quantity_units,o.quantity_units-o.filled_quantity_units,o.status,o.created_at,o.expires_at
  from rim_private.security_orders o
  join rim_private.security_markets m on m.id=o.market_id
  join rim_private.channel_securities i on i.id=m.instrument_id
  where o.owner_user_id=auth.uid()
  order by o.created_at desc,o.id desc limit least(greatest(coalesce(p_limit,50),1),100)
$$;

revoke all on function public.rim_security_issue_instrument(uuid,text,text,text,text,text,bigint,bigint,bigint,integer,integer,timestamptz,text) from public,anon;
revoke all on function public.rim_security_place_limit_order(uuid,text,bigint,bigint,text,timestamptz) from public,anon;
revoke all on function public.rim_security_cancel_order(uuid) from public,anon;
revoke all on function public.rim_security_my_channels() from public,anon;
revoke all on function public.rim_security_list_markets() from public,anon;
revoke all on function public.rim_security_market_snapshot(uuid,integer) from public,anon;
revoke all on function public.rim_security_my_positions(integer) from public,anon;
revoke all on function public.rim_security_my_orders(integer) from public,anon;
grant execute on function public.rim_security_issue_instrument(uuid,text,text,text,text,text,bigint,bigint,bigint,integer,integer,timestamptz,text) to authenticated;
grant execute on function public.rim_security_place_limit_order(uuid,text,bigint,bigint,text,timestamptz) to authenticated;
grant execute on function public.rim_security_cancel_order(uuid) to authenticated;
grant execute on function public.rim_security_my_channels() to authenticated;
grant execute on function public.rim_security_list_markets() to authenticated;
grant execute on function public.rim_security_market_snapshot(uuid,integer) to authenticated;
grant execute on function public.rim_security_my_positions(integer) to authenticated;
grant execute on function public.rim_security_my_orders(integer) to authenticated;

do $publication$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime')
     and not exists(
       select 1 from pg_publication_tables
       where pubname='supabase_realtime' and schemaname='public' and tablename='rim_security_quote_ticks'
     ) then
    alter publication supabase_realtime add table public.rim_security_quote_ticks;
  end if;
end;
$publication$;

comment on table rim_private.channel_securities is
  'Closed-loop virtual channel securities. Bond coupon payment scheduling is not included in v1.';
comment on table rim_private.security_entries is
  'Append-only, double-entry journal of channel security units; never mutate or delete posted entries.';
comment on table public.rim_security_quote_ticks is
  'Public-safe realtime trade ticks. Contains no account IDs, user IDs, order IDs or private metadata.';

commit;
