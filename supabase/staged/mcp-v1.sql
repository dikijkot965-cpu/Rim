-- STAGED ONLY. Do not apply until isolated PostgreSQL 17 tests and MCP endpoint review pass.
-- RIM MCP v1: scoped, read-only Model Context Protocol access.
-- No message-body tools; secret chats and E2E conversations are deliberately excluded.

begin;

create table if not exists public.rim_mcp_connections (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 3 and 64),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  scopes text[] not null check (
    cardinality(scopes) between 1 and 4
    and scopes <@ array['identity:read','conversations:metadata:read','finance:read','exchange:read']::text[]
  ),
  expires_at timestamptz not null,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rim_mcp_connection_expiry_check check (expires_at > created_at)
);
create index if not exists rim_mcp_connections_owner_idx
  on public.rim_mcp_connections(owner_user_id,created_at desc);
create index if not exists rim_mcp_connections_active_idx
  on public.rim_mcp_connections(expires_at)
  where revoked_at is null;

create table if not exists public.rim_mcp_audit (
  id bigint generated always as identity primary key,
  connection_id uuid references public.rim_mcp_connections(id) on delete set null,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  method text not null check (length(method) between 1 and 80),
  tool_name text,
  result_code text not null check (result_code in ('ok','denied','error')),
  duration_ms integer not null default 0 check (duration_ms between 0 and 60000),
  created_at timestamptz not null default now()
);
create index if not exists rim_mcp_audit_owner_created_idx
  on public.rim_mcp_audit(owner_user_id,created_at desc);
create index if not exists rim_mcp_audit_connection_created_idx
  on public.rim_mcp_audit(connection_id,created_at desc);

create table if not exists public.rim_mcp_rate_buckets (
  connection_id uuid not null references public.rim_mcp_connections(id) on delete cascade,
  window_bucket bigint not null,
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now(),
  primary key(connection_id,window_bucket)
);

alter table public.rim_mcp_connections enable row level security;
alter table public.rim_mcp_audit enable row level security;
alter table public.rim_mcp_rate_buckets enable row level security;
revoke all on public.rim_mcp_connections,public.rim_mcp_audit,public.rim_mcp_rate_buckets from public,anon,authenticated;
grant select,insert,update,delete on public.rim_mcp_connections,public.rim_mcp_audit,public.rim_mcp_rate_buckets to service_role;
grant usage,select on sequence public.rim_mcp_audit_id_seq to service_role;

create or replace function public.rim_mcp_check_rate_limit(
  p_connection_id uuid,p_limit integer default 60,p_window_seconds integer default 60
) returns boolean language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare v_bucket bigint; v_count integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'service_role_required' using errcode='42501';
  end if;
  if p_connection_id is null or p_limit<1 or p_limit>600 or p_window_seconds<1 or p_window_seconds>3600 then
    raise exception 'invalid_rate_limit_parameters' using errcode='22023';
  end if;
  v_bucket:=floor(extract(epoch from clock_timestamp())/p_window_seconds)::bigint;
  delete from public.rim_mcp_rate_buckets
    where connection_id=p_connection_id
      and window_bucket<v_bucket-ceil(86400::numeric/p_window_seconds)::bigint;
  insert into public.rim_mcp_rate_buckets as bucket(connection_id,window_bucket,request_count)
    values(p_connection_id,v_bucket,1)
    on conflict(connection_id,window_bucket) do update
      set request_count=bucket.request_count+1,updated_at=clock_timestamp()
    returning request_count into v_count;
  return v_count<=p_limit;
end;
$$;

create or replace function public.rim_mcp_list_financial_accounts(p_user_id uuid)
returns table(
  currency_code text,currency_name text,currency_symbol text,fraction_digits smallint,
  balance_minor_units bigint,reserved_minor_units bigint,available_minor_units bigint
)
language plpgsql volatile security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'service_role_required' using errcode='42501';
  end if;
  if p_user_id is null then raise exception 'user_id_required' using errcode='22023'; end if;
  return query
    select c.currency_code,c.name,c.symbol,c.fraction_digits,
      coalesce(b.balance,0)::bigint,coalesce(h.reserved,0)::bigint,
      (coalesce(b.balance,0)-coalesce(h.reserved,0))::bigint
    from rim_private.financial_accounts a
    join rim_private.financial_currencies c on c.currency_code=a.currency_code
    left join lateral (
      select coalesce(sum(case when e.side='credit' then e.amount_minor_units else -e.amount_minor_units end),0)::numeric as balance
      from rim_private.financial_entries e where e.account_id=a.id
    ) b on true
    left join lateral (
      select coalesce(sum(x.amount_minor_units),0)::numeric as reserved
      from rim_private.financial_holds x
      where x.account_id=a.id and x.status='active' and x.expires_at>clock_timestamp()
    ) h on true
    where a.owner_type='user' and a.owner_id=p_user_id and a.account_type='liability'
    order by c.currency_code;
end;
$$;

create or replace function public.rim_mcp_list_exchange_markets()
returns table(
  market_id uuid,base_currency_code text,base_currency_name text,base_symbol text,base_fraction_digits smallint,
  quote_currency_code text,quote_currency_name text,quote_symbol text,quote_fraction_digits smallint,
  market_status text,created_at timestamptz
)
language plpgsql stable security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'service_role_required' using errcode='42501';
  end if;
  return query
    select m.id,b.currency_code,b.name,b.symbol,b.fraction_digits,
      q.currency_code,q.name,q.symbol,q.fraction_digits,m.status,m.created_at
    from rim_private.exchange_markets m
    join rim_private.financial_currencies b on b.currency_code=m.base_currency_code
    join rim_private.financial_currencies q on q.currency_code=m.quote_currency_code
    where m.status in ('active','paused')
    order by m.created_at,m.id;
end;
$$;

create or replace function public.rim_mcp_get_order_book(p_market_id uuid,p_depth integer default 20)
returns jsonb language plpgsql volatile security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
declare v_market rim_private.exchange_markets%rowtype; v_bids jsonb; v_asks jsonb; v_trades jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'service_role_required' using errcode='42501';
  end if;
  if p_market_id is null or p_depth<1 or p_depth>50 then
    raise exception 'invalid_order_book_request' using errcode='22023';
  end if;
  select * into v_market from rim_private.exchange_markets where id=p_market_id;
  if not found then raise exception 'exchange_market_not_found' using errcode='P0002'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('price_minor_units',levels.price,'quantity_minor_units',levels.quantity,'order_count',levels.orders)
    order by levels.price desc),'[]'::jsonb) into v_bids
  from (
    select limit_price_minor_units price,sum(quantity_minor_units-filled_quantity_minor_units)::bigint quantity,count(*)::integer orders
    from rim_private.exchange_orders
    where market_id=p_market_id and side='buy' and status in ('open','partial') and expires_at>clock_timestamp()
    group by limit_price_minor_units order by limit_price_minor_units desc limit p_depth
  ) levels;
  select coalesce(jsonb_agg(jsonb_build_object('price_minor_units',levels.price,'quantity_minor_units',levels.quantity,'order_count',levels.orders)
    order by levels.price asc),'[]'::jsonb) into v_asks
  from (
    select limit_price_minor_units price,sum(quantity_minor_units-filled_quantity_minor_units)::bigint quantity,count(*)::integer orders
    from rim_private.exchange_orders
    where market_id=p_market_id and side='sell' and status in ('open','partial') and expires_at>clock_timestamp()
    group by limit_price_minor_units order by limit_price_minor_units asc limit p_depth
  ) levels;
  select coalesce(jsonb_agg(jsonb_build_object('trade_id',t.id,'price_minor_units',t.execution_price_minor_units,
    'quantity_minor_units',t.quantity_minor_units,'quote_notional_minor_units',t.quote_notional_minor_units,
    'created_at',t.created_at) order by t.created_at desc,t.id desc),'[]'::jsonb)
    into v_trades from (select * from rim_private.exchange_trades where market_id=p_market_id
      order by created_at desc,id desc limit 30) t;
  return jsonb_build_object('market_id',v_market.id,'base_currency_code',v_market.base_currency_code,
    'quote_currency_code',v_market.quote_currency_code,'status',v_market.status,
    'bids',v_bids,'asks',v_asks,'recent_trades',v_trades);
end;
$$;

create or replace function public.rim_mcp_my_orders(p_user_id uuid,p_limit integer default 50)
returns table(
  order_id uuid,market_id uuid,base_currency_code text,quote_currency_code text,
  side text,limit_price_minor_units bigint,quantity_minor_units bigint,
  filled_quantity_minor_units bigint,remaining_quantity_minor_units bigint,
  order_status text,created_at timestamptz,expires_at timestamptz
)
language plpgsql stable security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then
    raise exception 'service_role_required' using errcode='42501';
  end if;
  if p_user_id is null or p_limit<1 or p_limit>100 then
    raise exception 'invalid_order_history_request' using errcode='22023';
  end if;
  return query
    select o.id,o.market_id,m.base_currency_code,m.quote_currency_code,o.side,
      o.limit_price_minor_units,o.quantity_minor_units,o.filled_quantity_minor_units,
      o.quantity_minor_units-o.filled_quantity_minor_units,o.status,o.created_at,o.expires_at
    from rim_private.exchange_orders o
    join rim_private.exchange_markets m on m.id=o.market_id
    where o.owner_user_id=p_user_id
    order by o.created_at desc,o.id desc
    limit p_limit;
end;
$$;

revoke all on function public.rim_mcp_check_rate_limit(uuid,integer,integer) from public,anon,authenticated;
revoke all on function public.rim_mcp_list_financial_accounts(uuid) from public,anon,authenticated;
revoke all on function public.rim_mcp_list_exchange_markets() from public,anon,authenticated;
revoke all on function public.rim_mcp_get_order_book(uuid,integer) from public,anon,authenticated;
revoke all on function public.rim_mcp_my_orders(uuid,integer) from public,anon,authenticated;
grant execute on function public.rim_mcp_check_rate_limit(uuid,integer,integer) to service_role;
grant execute on function public.rim_mcp_list_financial_accounts(uuid) to service_role;
grant execute on function public.rim_mcp_list_exchange_markets() to service_role;
grant execute on function public.rim_mcp_get_order_book(uuid,integer) to service_role;
grant execute on function public.rim_mcp_my_orders(uuid,integer) to service_role;

commit;
