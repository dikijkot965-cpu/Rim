-- STAGED ONLY. Do not execute against production until local replay, live-schema
-- comparison, security review, and a rollback plan are complete.
-- Closed-loop virtual units only. No cash deposits, withdrawals, external settlement,
-- payment-provider integration, custody, or real-world securities are implemented.

begin;

create schema if not exists rim_private;
revoke all on schema rim_private from public, anon, authenticated;
grant usage on schema rim_private to service_role;

create table if not exists rim_private.financial_currencies (
  currency_code text primary key check (currency_code ~ '^[A-Z][A-Z0-9_-]{1,11}$'),
  name text not null check (char_length(name) between 1 and 80),
  symbol text not null check (char_length(symbol) between 1 and 12),
  fraction_digits smallint not null default 2 check (fraction_digits between 0 and 6),
  status text not null default 'active' check (status in ('draft','active','frozen','retired')),
  allow_transfers boolean not null default true,
  allow_trading boolean not null default false,
  max_supply_minor_units bigint check (max_supply_minor_units is null or max_supply_minor_units > 0),
  total_supply_minor_units bigint not null default 0 check (total_supply_minor_units >= 0),
  issuer_user_id uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists rim_private.financial_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('user','platform','central_bank','bank','treasury','channel','issuer','clearing')),
  owner_id uuid not null,
  currency_code text not null references rim_private.financial_currencies(currency_code) on update restrict on delete restrict,
  account_type text not null check (account_type in ('asset','liability','equity','income','expense')),
  status text not null default 'active' check (status in ('active','frozen','closed')),
  allow_overdraft boolean not null default false,
  overdraft_limit_minor_units bigint not null default 0 check (overdraft_limit_minor_units >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_accounts_overdraft_guard check (
    (allow_overdraft and overdraft_limit_minor_units > 0)
    or (not allow_overdraft and overdraft_limit_minor_units = 0)
  ),
  constraint financial_accounts_owner_currency_type_unique unique(owner_type,owner_id,currency_code,account_type)
);
create index if not exists financial_accounts_owner_idx
  on rim_private.financial_accounts(owner_type,owner_id,currency_code);

create table if not exists rim_private.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  transaction_type text not null check (transaction_type in ('transfer','issuance','adjustment')),
  status text not null default 'pending' check (status in ('pending','posted','reversed')),
  reference text,
  description text not null default '' check (char_length(description) <= 500),
  created_at timestamptz not null default now(),
  posted_at timestamptz,
  reversed_by uuid references rim_private.financial_transactions(id),
  constraint financial_transactions_actor_idempotency_unique unique(actor_user_id,idempotency_key),
  constraint financial_transactions_posted_timestamp check ((status = 'pending' and posted_at is null) or (status <> 'pending' and posted_at is not null))
);
create index if not exists financial_transactions_actor_created_idx
  on rim_private.financial_transactions(actor_user_id,created_at desc);

create table if not exists rim_private.financial_entries (
  id bigint generated always as identity primary key,
  transaction_id uuid not null references rim_private.financial_transactions(id) on delete restrict,
  account_id uuid not null references rim_private.financial_accounts(id) on delete restrict,
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  side text not null check (side in ('debit','credit')),
  amount_minor_units bigint not null check (amount_minor_units > 0),
  created_at timestamptz not null default now()
);
create index if not exists financial_entries_account_currency_idx
  on rim_private.financial_entries(account_id,currency_code,id);
create index if not exists financial_entries_transaction_idx
  on rim_private.financial_entries(transaction_id,id);

create table if not exists rim_private.financial_holds (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references rim_private.financial_accounts(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  amount_minor_units bigint not null check (amount_minor_units > 0),
  status text not null default 'active' check (status in ('active','released','captured','expired')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint financial_holds_actor_idempotency_unique unique(actor_user_id,idempotency_key)
);
create index if not exists financial_holds_account_active_idx
  on rim_private.financial_holds(account_id,expires_at) where status='active';

alter table rim_private.financial_currencies enable row level security;
alter table rim_private.financial_accounts enable row level security;
alter table rim_private.financial_transactions enable row level security;
alter table rim_private.financial_entries enable row level security;
alter table rim_private.financial_holds enable row level security;

revoke all on all tables in schema rim_private from public, anon, authenticated;
revoke all on all sequences in schema rim_private from public, anon, authenticated;
grant select,insert,update,delete on all tables in schema rim_private to service_role;
grant usage,select on all sequences in schema rim_private to service_role;

create or replace function rim_private.guard_financial_entry()
returns trigger language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $$
declare
  v_status text;
  v_currency text;
begin
  if tg_op <> 'INSERT' then
    raise exception 'financial_entries_are_append_only' using errcode='55000';
  end if;
  select status into v_status from rim_private.financial_transactions where id=new.transaction_id;
  if v_status is distinct from 'pending' then
    raise exception 'financial_entry_requires_pending_transaction' using errcode='23514';
  end if;
  select currency_code into v_currency from rim_private.financial_accounts where id=new.account_id;
  if v_currency is distinct from new.currency_code then
    raise exception 'financial_entry_currency_mismatch' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger financial_entries_append_only
before insert or update or delete on rim_private.financial_entries
for each row execute function rim_private.guard_financial_entry();

create or replace function rim_private.assert_financial_transaction_balanced()
returns trigger language plpgsql security definer
set search_path = pg_catalog, rim_private
as $$
declare
  v_count bigint;
  v_bad bigint;
begin
  select count(*), count(*) filter (where debit_total <> credit_total or debit_total = 0)
    into v_count,v_bad
  from (
    select currency_code,
      coalesce(sum(amount_minor_units) filter (where side='debit'),0)::numeric as debit_total,
      coalesce(sum(amount_minor_units) filter (where side='credit'),0)::numeric as credit_total
    from rim_private.financial_entries
    where transaction_id=new.transaction_id
    group by currency_code
  ) totals;
  if v_count < 1 or v_bad > 0 then
    raise exception 'financial_transaction_not_balanced' using errcode='23514';
  end if;
  if exists (
    select 1 from rim_private.financial_transactions
    where id=new.transaction_id and status <> 'posted'
  ) then
    raise exception 'financial_transaction_must_be_posted' using errcode='23514';
  end if;
  return null;
end;
$$;
create constraint trigger financial_entries_balance_deferred
after insert on rim_private.financial_entries
deferrable initially deferred
for each row execute function rim_private.assert_financial_transaction_balanced();

-- Also validate the transaction row, closing the empty-posted-transaction path.
create or replace function rim_private.assert_posted_transaction_has_entries()
returns trigger language plpgsql security definer
set search_path = pg_catalog, rim_private
as $$
declare v_groups bigint; v_bad bigint;
begin
  if new.status <> 'posted' then return null; end if;
  select count(*), count(*) filter (where debit_total <> credit_total or debit_total = 0)
    into v_groups,v_bad
  from (
    select currency_code,
      coalesce(sum(amount_minor_units) filter (where side='debit'),0)::numeric as debit_total,
      coalesce(sum(amount_minor_units) filter (where side='credit'),0)::numeric as credit_total
    from rim_private.financial_entries where transaction_id=new.id group by currency_code
  ) totals;
  if v_groups < 1 or v_bad > 0 then
    raise exception 'financial_transaction_not_balanced' using errcode='23514';
  end if;
  return null;
end;
$$;

create constraint trigger financial_transactions_posted_balance_deferred
after insert or update on rim_private.financial_transactions
deferrable initially deferred
for each row execute function rim_private.assert_posted_transaction_has_entries();

create or replace function rim_private.guard_posted_transaction()
returns trigger language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $$
begin
  if tg_op='DELETE' then
    if old.status='posted' then raise exception 'posted_financial_transactions_are_immutable' using errcode='55000'; end if;
    return old;
  end if;
  if old.status='posted' and row(new.*) is distinct from row(old.*) then
    raise exception 'posted_financial_transactions_are_immutable' using errcode='55000';
  end if;
  return new;
end;
$$;
create trigger financial_transactions_immutable
before update or delete on rim_private.financial_transactions
for each row execute function rim_private.guard_posted_transaction();

create or replace function public.rim_finance_create_currency(
  p_currency_code text,p_name text,p_symbol text,p_fraction_digits smallint default 2,
  p_max_supply_minor_units bigint default null
) returns text
language plpgsql security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'financial_admin_required' using errcode='42501';
  end if;
  if p_currency_code is null or p_currency_code !~ '^[A-Z][A-Z0-9_-]{1,11}$'
     or p_name is null or char_length(trim(p_name)) not between 1 and 80
     or p_symbol is null or char_length(trim(p_symbol)) not between 1 and 12
     or p_fraction_digits not between 0 and 6
     or (p_max_supply_minor_units is not null and p_max_supply_minor_units <= 0) then
    raise exception 'invalid_currency_definition' using errcode='22023';
  end if;
  insert into rim_private.financial_currencies(
    currency_code,name,symbol,fraction_digits,status,issuer_user_id,max_supply_minor_units
  ) values (p_currency_code,trim(p_name),trim(p_symbol),p_fraction_digits,'active',v_actor,p_max_supply_minor_units);
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('central_bank',v_actor,p_currency_code,'asset');
  return p_currency_code;
end;
$$;

create or replace function public.rim_finance_open_my_wallet(p_currency_code text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid := auth.uid(); v_account uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code=p_currency_code and status='active') then
    raise exception 'currency_not_active' using errcode='22023';
  end if;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_account from rim_private.financial_accounts
    where owner_type='user' and owner_id=v_actor and currency_code=p_currency_code and account_type='liability';
  return v_account;
end;
$$;

create or replace function public.rim_finance_my_accounts()
returns table(
  account_id uuid,currency_code text,currency_name text,currency_symbol text,
  fraction_digits smallint,balance_minor_units bigint,reserved_minor_units bigint,
  available_minor_units bigint,account_status text
)
language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
  select a.id,a.currency_code,c.name,c.symbol,c.fraction_digits,
    coalesce(sum(case when e.side='credit' then e.amount_minor_units else -e.amount_minor_units end),0)::bigint,
    coalesce(h.reserved,0)::bigint,
    (coalesce(sum(case when e.side='credit' then e.amount_minor_units else -e.amount_minor_units end),0)-coalesce(h.reserved,0))::bigint,
    a.status
  from rim_private.financial_accounts a
  join rim_private.financial_currencies c on c.currency_code=a.currency_code
  left join rim_private.financial_entries e on e.account_id=a.id
  left join lateral (
    select sum(x.amount_minor_units) as reserved from rim_private.financial_holds x
    where x.account_id=a.id and x.status='active' and x.expires_at>now()
  ) h on true
  where a.owner_type='user' and a.owner_id=auth.uid()
  group by a.id,a.currency_code,c.name,c.symbol,c.fraction_digits,h.reserved,a.status
  order by a.currency_code
$$;

create or replace function public.rim_finance_transfer(
  p_recipient_user_id uuid,p_currency_code text,p_amount_minor_units bigint,p_idempotency_key text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid := auth.uid(); v_sender uuid; v_recipient uuid;
  v_tx uuid; v_existing rim_private.financial_transactions%rowtype;
  v_hash text; v_balance numeric; v_reserved numeric;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_recipient_user_id is null or p_recipient_user_id=v_actor or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_transfer_request' using errcode='22023';
  end if;
  if not exists(select 1 from rim_private.financial_currencies
    where currency_code=p_currency_code and status='active' and allow_transfers) then
    raise exception 'currency_transfer_disabled' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users where id=p_recipient_user_id) then
    raise exception 'recipient_not_found' using errcode='P0002';
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',p_recipient_user_id,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_sender from rim_private.financial_accounts
    where owner_type='user' and owner_id=v_actor and currency_code=p_currency_code and account_type='liability';
  select id into v_recipient from rim_private.financial_accounts
    where owner_type='user' and owner_id=p_recipient_user_id and currency_code=p_currency_code and account_type='liability';
  perform id from rim_private.financial_accounts where id in (v_sender,v_recipient) order by id for update;
  if (select count(*) from rim_private.financial_accounts
      where id in (v_sender,v_recipient) and status='active') <> 2 then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;

  v_hash:=md5(concat_ws('|','transfer',p_recipient_user_id::text,p_currency_code,p_amount_minor_units::text));
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'transfer','Internal RIM wallet transfer')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions
      where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true); end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;

  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_sender;
  select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
    where account_id=v_sender and status='active' and expires_at>now();
  if v_balance-v_reserved<p_amount_minor_units then
    raise exception 'insufficient_available_balance' using errcode='23514';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_sender,p_currency_code,'debit',p_amount_minor_units),
          (v_tx,v_recipient,p_currency_code,'credit',p_amount_minor_units);
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false);
end;
$$;

create or replace function public.rim_finance_create_hold(
  p_currency_code text,p_amount_minor_units bigint,p_idempotency_key text,p_expires_at timestamptz
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_account uuid; v_hold uuid; v_hash text;
  v_balance numeric; v_reserved numeric; v_existing rim_private.financial_holds%rowtype;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_amount_minor_units is null or p_amount_minor_units<=0 or p_expires_at is null or p_expires_at<=now()
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_hold_request' using errcode='22023';
  end if;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    select 'user',v_actor,p_currency_code,'liability'
    where exists(select 1 from rim_private.financial_currencies where currency_code=p_currency_code and status='active')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_account from rim_private.financial_accounts
    where owner_type='user' and owner_id=v_actor and currency_code=p_currency_code and account_type='liability'
    for update;
  if v_account is null then raise exception 'currency_not_active' using errcode='22023'; end if;
  if not exists(select 1 from rim_private.financial_accounts where id=v_account and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;
  v_hash:=md5(concat_ws('|','hold',p_currency_code,p_amount_minor_units::text,extract(epoch from p_expires_at)::text));
  select * into v_existing from rim_private.financial_holds where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return v_existing.id;
  end if;
  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_account;
  select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
    where account_id=v_account and status='active' and expires_at>now();
  if v_balance-v_reserved<p_amount_minor_units then raise exception 'insufficient_available_balance' using errcode='23514'; end if;
  insert into rim_private.financial_holds(account_id,actor_user_id,idempotency_key,request_hash,amount_minor_units,expires_at)
    values(v_account,v_actor,p_idempotency_key,v_hash,p_amount_minor_units,p_expires_at) returning id into v_hold;
  return v_hold;
end;
$$;

create or replace function public.rim_finance_release_my_hold(p_hold_id uuid)
returns boolean language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_updated integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  update rim_private.financial_holds set status='released',updated_at=now()
    where id=p_hold_id and actor_user_id=v_actor and status='active';
  get diagnostics v_updated=row_count;
  return v_updated=1;
end;
$$;

create or replace function public.rim_finance_issue_to_user(
  p_user_id uuid,p_currency_code text,p_amount_minor_units bigint,p_idempotency_key text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_issuer uuid; v_issuer_account uuid; v_recipient uuid;
  v_tx uuid; v_existing rim_private.financial_transactions%rowtype; v_hash text; v_supply bigint; v_cap bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'financial_admin_required' using errcode='42501';
  end if;
  if p_user_id is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_issuance_request' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users where id=p_user_id) then
    raise exception 'recipient_not_found' using errcode='P0002';
  end if;
  select issuer_user_id,total_supply_minor_units,max_supply_minor_units into v_issuer,v_supply,v_cap
    from rim_private.financial_currencies where currency_code=p_currency_code and status='active' for update;
  if v_issuer is null then raise exception 'currency_not_active' using errcode='22023'; end if;
  select id into v_issuer_account from rim_private.financial_accounts
    where owner_type='central_bank' and owner_id=v_issuer and currency_code=p_currency_code and account_type='asset' for update;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',p_user_id,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_recipient from rim_private.financial_accounts
    where owner_type='user' and owner_id=p_user_id and currency_code=p_currency_code and account_type='liability' for update;
  if v_issuer_account is null or v_recipient is null then
    raise exception 'financial_account_missing' using errcode='55000';
  end if;
  if not exists(select 1 from rim_private.financial_accounts where id=v_recipient and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;
  v_hash:=md5(concat_ws('|','issuance',p_user_id::text,p_currency_code,p_amount_minor_units::text));
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'issuance','Authorized internal currency issuance')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true); end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;
  if v_cap is not null and v_supply+p_amount_minor_units>v_cap then
    raise exception 'currency_supply_cap_exceeded' using errcode='23514';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_issuer_account,p_currency_code,'debit',p_amount_minor_units),
          (v_tx,v_recipient,p_currency_code,'credit',p_amount_minor_units);
  update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units+p_amount_minor_units,updated_at=now()
    where currency_code=p_currency_code;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,'new_supply_minor_units',v_supply+p_amount_minor_units);
end;
$$;

revoke all on function public.rim_finance_create_currency(text,text,text,smallint,bigint) from public,anon,authenticated;
revoke all on function public.rim_finance_open_my_wallet(text) from public,anon,authenticated;
revoke all on function public.rim_finance_my_accounts() from public,anon,authenticated;
revoke all on function public.rim_finance_transfer(uuid,text,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_finance_create_hold(text,bigint,text,timestamptz) from public,anon,authenticated;
revoke all on function public.rim_finance_release_my_hold(uuid) from public,anon,authenticated;
revoke all on function public.rim_finance_issue_to_user(uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.rim_finance_create_currency(text,text,text,smallint,bigint) to authenticated;
grant execute on function public.rim_finance_open_my_wallet(text) to authenticated;
grant execute on function public.rim_finance_my_accounts() to authenticated;
grant execute on function public.rim_finance_transfer(uuid,text,bigint,text) to authenticated;
grant execute on function public.rim_finance_create_hold(text,bigint,text,timestamptz) to authenticated;
grant execute on function public.rim_finance_release_my_hold(uuid) to authenticated;
grant execute on function public.rim_finance_issue_to_user(uuid,text,bigint,text) to authenticated;

commit;
 then
    raise exception 'invalid_issuance_request' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users where id=p_user_id) then
    raise exception 'recipient_not_found' using errcode='P0002';
  end if;
  select issuer_user_id,total_supply_minor_units,max_supply_minor_units into v_issuer,v_supply,v_cap
    from rim_private.financial_currencies where currency_code=p_currency_code and status='active' for update;
  if v_issuer is null then raise exception 'currency_not_active' using errcode='22023'; end if;
  select id into v_issuer_account from rim_private.financial_accounts
    where owner_type='central_bank' and owner_id=v_issuer and currency_code=p_currency_code and account_type='asset' for update;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',p_user_id,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_recipient from rim_private.financial_accounts
    where owner_type='user' and owner_id=p_user_id and currency_code=p_currency_code and account_type='liability' for update;
  v_hash:=md5(concat_ws('|','issuance',p_user_id::text,p_currency_code,p_amount_minor_units::text));
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'issuance','Authorized internal currency issuance')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true); end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;
  if v_cap is not null and v_supply+p_amount_minor_units>v_cap then
    raise exception 'currency_supply_cap_exceeded' using errcode='23514';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_issuer_account,p_currency_code,'debit',p_amount_minor_units),
          (v_tx,v_recipient,p_currency_code,'credit',p_amount_minor_units);
  update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units+p_amount_minor_units,updated_at=now()
    where currency_code=p_currency_code;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,'new_supply_minor_units',v_supply+p_amount_minor_units);
end;
$$;

revoke all on function public.rim_finance_create_currency(text,text,text,smallint,bigint) from public,anon,authenticated;
revoke all on function public.rim_finance_open_my_wallet(text) from public,anon,authenticated;
revoke all on function public.rim_finance_my_accounts() from public,anon,authenticated;
revoke all on function public.rim_finance_transfer(uuid,text,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_finance_create_hold(text,bigint,text,timestamptz) from public,anon,authenticated;
revoke all on function public.rim_finance_release_my_hold(uuid) from public,anon,authenticated;
revoke all on function public.rim_finance_issue_to_user(uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.rim_finance_create_currency(text,text,text,smallint,bigint) to authenticated;
grant execute on function public.rim_finance_open_my_wallet(text) to authenticated;
grant execute on function public.rim_finance_my_accounts() to authenticated;
grant execute on function public.rim_finance_transfer(uuid,text,bigint,text) to authenticated;
grant execute on function public.rim_finance_create_hold(text,bigint,text,timestamptz) to authenticated;
grant execute on function public.rim_finance_release_my_hold(uuid) to authenticated;
grant execute on function public.rim_finance_issue_to_user(uuid,text,bigint,text) to authenticated;

commit;
