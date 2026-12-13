-- RIM manual cash-in / cash-out request workflow v1.
-- This is an administrative request queue, not a payment processor.
-- Never collect full card PAN, CVV, PIN, passwords or one-time codes.
begin;

create or replace function rim_private.looks_like_card_number(p_value text)
returns boolean language plpgsql immutable
set search_path=pg_catalog
as $card$
declare
  v_digits text:=regexp_replace(coalesce(p_value,''),'[^0-9]','','g');
  v_sum integer:=0; v_digit integer; v_double boolean:=false; v_i integer;
begin
  if length(v_digits) not between 13 and 19 then return false; end if;
  for v_i in reverse length(v_digits)..1 loop
    v_digit:=substring(v_digits,v_i,1)::integer;
    if v_double then
      v_digit:=v_digit*2;
      if v_digit>9 then v_digit:=v_digit-9; end if;
    end if;
    v_sum:=v_sum+v_digit;
    v_double:=not v_double;
  end loop;
  return v_sum%10=0;
end;
$card$;
revoke all on function rim_private.looks_like_card_number(text) from public,anon,authenticated;

create table if not exists rim_private.financial_payment_instructions (
  currency_code text primary key references rim_private.financial_currencies(currency_code) on delete restrict,
  method text not null check (method in ('bank_transfer','phone_transfer')),
  details text not null check (length(btrim(details)) between 3 and 1000),
  recipient_label text not null default 'RIM',
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now()
);

create table if not exists rim_private.financial_cash_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  direction text not null check (direction in ('deposit','withdrawal')),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  amount_minor_units bigint not null check (amount_minor_units > 0),
  method text not null check (method in ('bank_transfer','phone_transfer')),
  payout_details text not null check (length(btrim(payout_details)) between 3 and 200),
  status text not null default 'pending' check (status in ('pending','rejected','settled')),
  hold_id uuid references rim_private.financial_holds(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  admin_note text not null default '' check (length(admin_note) <= 500),
  external_reference text not null default '' check (length(external_reference) <= 120),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  push_notified_at timestamptz,
  constraint financial_cash_requests_idempotency unique(user_id,idempotency_key),
  constraint financial_cash_requests_direction_hold check (
    (direction='deposit' and hold_id is null) or (direction='withdrawal' and hold_id is not null)
  ),
  constraint financial_cash_requests_review_state check (
    (status='pending' and reviewed_by is null and reviewed_at is null and settled_at is null)
    or (status='rejected' and reviewed_by is not null and reviewed_at is not null and settled_at is null)
    or (status='settled' and reviewed_by is not null and reviewed_at is not null and settled_at is not null)
  )
);
create index if not exists financial_cash_requests_user_idx
  on rim_private.financial_cash_requests(user_id,created_at desc);
create index if not exists financial_cash_requests_admin_idx
  on rim_private.financial_cash_requests(status,created_at asc) where status='pending';

alter table rim_private.financial_payment_instructions enable row level security;
alter table rim_private.financial_cash_requests enable row level security;
revoke all on rim_private.financial_payment_instructions,rim_private.financial_cash_requests from public,anon,authenticated;
grant select,insert,update,delete on rim_private.financial_payment_instructions,rim_private.financial_cash_requests to service_role;

create or replace function public.rim_finance_get_payment_instructions()
returns table(currency_code text,method text,details text,recipient_label text,updated_at timestamptz)
language plpgsql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select i.currency_code,i.method,i.details,i.recipient_label,i.updated_at
    from rim_private.financial_payment_instructions i
    join rim_private.financial_currencies c on c.currency_code=i.currency_code and c.status='active'
    order by i.currency_code;
end;
$$;

create or replace function public.rim_finance_create_cash_request(
  p_direction text,p_currency_code text,p_amount_minor_units bigint,
  p_method text,p_payout_details text,p_idempotency_key text
) returns uuid
language plpgsql security definer
set search_path=pg_catalog,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_request uuid; v_account uuid; v_hold uuid;
  v_balance numeric; v_reserved numeric; v_hash text; v_pending integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_direction is null or p_method is null or p_currency_code is null or p_direction not in ('deposit','withdrawal') or p_method not in ('bank_transfer','phone_transfer')
    or p_currency_code is null or p_amount_minor_units is null or p_amount_minor_units<=0
    or p_payout_details is null or length(btrim(p_payout_details)) not between 3 and 200
    or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_cash_request' using errcode='22023';
  end if;
  if rim_private.looks_like_card_number(p_payout_details) then
    raise exception 'card_pan_not_supported_use_tokenized_payment_provider' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtext(v_actor::text)::bigint);
  select count(*) into v_pending from rim_private.financial_cash_requests
    where user_id=v_actor and status='pending';
  if v_pending>=5 then raise exception 'too_many_pending_cash_requests' using errcode='54000'; end if;
  if p_direction='deposit' and not exists(
    select 1 from rim_private.financial_payment_instructions where currency_code=p_currency_code and method=p_method
  ) then
    raise exception 'payment_instructions_not_configured' using errcode='55000';
  end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code=p_currency_code and status='active') then
    raise exception 'currency_not_active' using errcode='22023';
  end if;
  v_hash:=md5(concat_ws('|','cash_request',p_direction,p_currency_code,p_amount_minor_units,p_method,btrim(p_payout_details)));
  if p_direction='withdrawal' then
    insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
      values('user',v_actor,p_currency_code,'liability')
      on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
    select id into v_account from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_actor and currency_code=p_currency_code and account_type='liability'
      for update;
    select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
      into v_balance from rim_private.financial_entries where account_id=v_account;
    select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
      where account_id=v_account and status='active' and expires_at>clock_timestamp();
    if v_balance-v_reserved<p_amount_minor_units then
      raise exception 'insufficient_available_balance' using errcode='23514';
    end if;
    insert into rim_private.financial_holds(account_id,actor_user_id,idempotency_key,request_hash,amount_minor_units,status,expires_at)
      values(v_account,v_actor,'cash-'||md5(p_idempotency_key),v_hash,p_amount_minor_units,'active','infinity'::timestamptz)
      returning id into v_hold;
  end if;
  insert into rim_private.financial_cash_requests(user_id,direction,currency_code,amount_minor_units,method,payout_details,hold_id,idempotency_key)
    values(v_actor,p_direction,p_currency_code,p_amount_minor_units,p_method,btrim(p_payout_details),v_hold,p_idempotency_key)
    returning id into v_request;
  return v_request;
exception when unique_violation then
  select id into v_request from rim_private.financial_cash_requests
    where user_id=v_actor and idempotency_key=p_idempotency_key and direction=p_direction
      and currency_code=p_currency_code and amount_minor_units=p_amount_minor_units
      and method=p_method and payout_details=btrim(p_payout_details);
  if v_request is not null then return v_request; end if;
  raise;
end;
$$;

create or replace function public.rim_finance_my_cash_requests(p_limit integer default 30)
returns table(request_id uuid,direction text,currency_code text,amount_minor_units bigint,method text,
  status text,admin_note text,created_at timestamptz,reviewed_at timestamptz)
language plpgsql stable security definer
set search_path=pg_catalog,auth,rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select r.id,r.direction,r.currency_code,r.amount_minor_units,r.method,r.status,r.admin_note,r.created_at,r.reviewed_at
    from rim_private.financial_cash_requests r where r.user_id=auth.uid()
    order by r.created_at desc,r.id desc limit least(greatest(coalesce(p_limit,30),1),100);
end;
$$;

create or replace function public.rim_finance_admin_set_payment_instructions(
  p_currency_code text,p_method text,p_details text,p_recipient_label text default 'RIM'
) returns boolean
language plpgsql security definer
set search_path=pg_catalog,public,auth,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'financial_admin_required' using errcode='42501';
  end if;
  if p_method not in ('bank_transfer','phone_transfer') or length(btrim(coalesce(p_details,''))) not between 3 and 1000
    or length(btrim(coalesce(p_recipient_label,''))) not between 1 and 80 then
    raise exception 'invalid_payment_instructions' using errcode='22023';
  end if;
  if rim_private.looks_like_card_number(p_details) then
    raise exception 'raw_card_pan_not_allowed_use_tokenized_provider' using errcode='22023';
  end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code=p_currency_code and status='active') then
    raise exception 'currency_not_active' using errcode='22023';
  end if;
  insert into rim_private.financial_payment_instructions(currency_code,method,details,recipient_label,updated_by)
    values(p_currency_code,p_method,btrim(p_details),btrim(p_recipient_label),v_actor)
    on conflict(currency_code) do update set method=excluded.method,details=excluded.details,
      recipient_label=excluded.recipient_label,updated_by=excluded.updated_by,updated_at=now();
  return true;
end;
$$;

create or replace function public.rim_finance_admin_list_cash_requests(p_status text default 'pending',p_limit integer default 100)
returns table(request_id uuid,user_id uuid,direction text,currency_code text,amount_minor_units bigint,
  method text,payout_details text,status text,admin_note text,external_reference text,created_at timestamptz)
language plpgsql stable security definer
set search_path=pg_catalog,public,auth,rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'financial_admin_required' using errcode='42501';
  end if;
  if p_status is null or p_status not in ('pending','rejected','settled','all') then raise exception 'invalid_request_status' using errcode='22023'; end if;
  return query select r.id,r.user_id,r.direction,r.currency_code,r.amount_minor_units,r.method,r.payout_details,
    r.status,r.admin_note,r.external_reference,r.created_at
    from rim_private.financial_cash_requests r
    where p_status='all' or r.status=p_status
    order by case when r.status='pending' then 0 else 1 end,r.created_at asc
    limit least(greatest(coalesce(p_limit,100),1),200);
end;
$$;

create or replace function public.rim_finance_admin_review_cash_request(
  p_request_id uuid,p_decision text,p_admin_note text default '',p_external_reference text default ''
) returns jsonb
language plpgsql security definer
set search_path=pg_catalog,public,auth,rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_request rim_private.financial_cash_requests%rowtype;
  v_user_account uuid; v_clearing_account uuid; v_tx uuid; v_hash text; v_supply bigint; v_cap bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then
    raise exception 'financial_admin_required' using errcode='42501';
  end if;
  if p_decision is null or p_decision not in ('settle','reject') or length(coalesce(p_admin_note,''))>500
    or length(coalesce(p_external_reference,''))>120 then raise exception 'invalid_review_action' using errcode='22023'; end if;
  select * into v_request from rim_private.financial_cash_requests where id=p_request_id for update;
  if not found then raise exception 'cash_request_not_found' using errcode='P0002'; end if;
  if v_request.status<>'pending' then
    return jsonb_build_object('request_id',v_request.id,'status',v_request.status,'replayed',true);
  end if;
  if p_decision='reject' then
    if v_request.hold_id is not null then
      update rim_private.financial_holds set status='released',updated_at=now()
        where id=v_request.hold_id and status='active';
    end if;
    update rim_private.financial_cash_requests set status='rejected',admin_note=coalesce(p_admin_note,''),
      reviewed_by=v_actor,reviewed_at=now(),external_reference=coalesce(p_external_reference,'')
      where id=v_request.id;
    return jsonb_build_object('request_id',v_request.id,'status','rejected');
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('clearing',v_request.id,v_request.currency_code,'asset')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_clearing_account from rim_private.financial_accounts
    where owner_type='clearing' and owner_id=v_request.id and currency_code=v_request.currency_code and account_type='asset';
  if v_request.direction='deposit' then
    insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
      values('user',v_request.user_id,v_request.currency_code,'liability')
      on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
    select id into v_user_account from rim_private.financial_accounts
      where owner_type='user' and owner_id=v_request.user_id and currency_code=v_request.currency_code and account_type='liability'
      for update;
  else
    v_user_account:=null;
    select account_id into v_user_account from rim_private.financial_holds where id=v_request.hold_id for update;
    if v_user_account is null then raise exception 'withdrawal_hold_missing' using errcode='55000'; end if;
    update rim_private.financial_holds set status='captured',updated_at=now()
      where id=v_request.hold_id and status='active';
    if not found then raise exception 'withdrawal_hold_not_active' using errcode='55000'; end if;
  end if;

  select total_supply_minor_units,max_supply_minor_units into v_supply,v_cap
    from rim_private.financial_currencies where currency_code=v_request.currency_code and status='active' for update;
  if not found then raise exception 'currency_not_active' using errcode='22023'; end if;
  if v_request.direction='deposit' then
    if v_supply::numeric+v_request.amount_minor_units::numeric>9223372036854775807 then
      raise exception 'currency_supply_overflow' using errcode='22003';
    end if;
    if v_cap is not null and v_supply::numeric+v_request.amount_minor_units::numeric>v_cap then
      raise exception 'currency_supply_cap_exceeded' using errcode='23514';
    end if;
    update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units+v_request.amount_minor_units,updated_at=now()
      where currency_code=v_request.currency_code;
  else
    if v_supply<v_request.amount_minor_units then raise exception 'currency_supply_underflow' using errcode='23514'; end if;
    update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units-v_request.amount_minor_units,updated_at=now()
      where currency_code=v_request.currency_code;
  end if;

  v_hash:=md5(concat_ws('|','cash_settlement',v_request.id::text,p_decision));
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,'cash-'||replace(v_request.id::text,'-',''),v_hash,'adjustment',
      case when v_request.direction='deposit' then 'Admin-confirmed external deposit' else 'Admin-confirmed external withdrawal' end)
    returning id into v_tx;
  if v_request.direction='deposit' then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_clearing_account,v_request.currency_code,'debit',v_request.amount_minor_units),
            (v_tx,v_user_account,v_request.currency_code,'credit',v_request.amount_minor_units);
  else
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_user_account,v_request.currency_code,'debit',v_request.amount_minor_units),
            (v_tx,v_clearing_account,v_request.currency_code,'credit',v_request.amount_minor_units);
  end if;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  update rim_private.financial_cash_requests set status='settled',admin_note=coalesce(p_admin_note,''),
    external_reference=coalesce(p_external_reference,''),reviewed_by=v_actor,reviewed_at=now(),settled_at=now()
    where id=v_request.id;
  return jsonb_build_object('request_id',v_request.id,'status','settled','transaction_id',v_tx);
end;
$$;

create or replace function public.rim_finance_claim_cash_request_push(p_request_id uuid,p_actor_user_id uuid)
returns table(request_owner_id uuid,request_direction text,currency_code text,amount_minor_units bigint,admin_user_ids uuid[])
language plpgsql security definer
set search_path=pg_catalog,public,auth,rim_private
as $push$
declare v_request rim_private.financial_cash_requests%rowtype;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'service_role_required' using errcode='42501';
  end if;
  select * into v_request from rim_private.financial_cash_requests
    where id=p_request_id and user_id=p_actor_user_id and status='pending' for update;
  if not found or v_request.push_notified_at is not null then return; end if;
  update rim_private.financial_cash_requests set push_notified_at=now() where id=v_request.id;
  return query select v_request.user_id,v_request.direction,v_request.currency_code,v_request.amount_minor_units,
    coalesce(array(select r.user_id from public.app_user_roles r where r.role in ('admin','superadmin') order by r.user_id),'{}'::uuid[]);
end;
$push$;
revoke all on function public.rim_finance_claim_cash_request_push(uuid,uuid) from public,anon,authenticated;
grant execute on function public.rim_finance_claim_cash_request_push(uuid,uuid) to service_role;

revoke all on function public.rim_finance_get_payment_instructions() from public,anon,authenticated;
revoke all on function public.rim_finance_create_cash_request(text,text,bigint,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_finance_my_cash_requests(integer) from public,anon,authenticated;
revoke all on function public.rim_finance_admin_set_payment_instructions(text,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_finance_admin_list_cash_requests(text,integer) from public,anon,authenticated;
revoke all on function public.rim_finance_admin_review_cash_request(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.rim_finance_get_payment_instructions() to authenticated;
grant execute on function public.rim_finance_create_cash_request(text,text,bigint,text,text,text) to authenticated;
grant execute on function public.rim_finance_my_cash_requests(integer) to authenticated;
grant execute on function public.rim_finance_admin_set_payment_instructions(text,text,text,text) to authenticated;
grant execute on function public.rim_finance_admin_list_cash_requests(text,integer) to authenticated;
grant execute on function public.rim_finance_admin_review_cash_request(uuid,text,text,text) to authenticated;

commit;
