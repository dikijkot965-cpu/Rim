-- RIM owner-issued private virtual currencies v1.
-- Owners may issue closed-loop units to RIM accounts and list their own currency
-- against an already trade-enabled quote currency. No external-money claim/redemption.
begin;

-- LUNA is the platform's internal quote unit. RUB/RUB-RIM remain settlement-only.
-- Only the platform-admin-issued LUNA catalogue entry is enabled as a quote asset.
update rim_private.financial_currencies c
set allow_trading=true,updated_at=now()
where c.currency_code='LUNA'
  and c.status='active'
  and exists (
    select 1 from public.app_user_roles r
    where r.user_id=c.issuer_user_id and r.role in ('admin','superadmin')
  );

create or replace function public.rim_finance_create_my_currency(
  p_currency_code text,p_name text,p_symbol text,p_fraction_digits smallint default 2,
  p_max_supply_minor_units bigint default null
) returns text
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_count integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_currency_code is null or p_currency_code !~ '^[A-Z][A-Z0-9_-]{1,11}$'
     or p_currency_code in ('RUB','RUB-RIM','LUNA')
     or p_name is null or char_length(trim(p_name)) not between 1 and 80
     or p_symbol is null or char_length(trim(p_symbol)) not between 1 and 12
     or p_fraction_digits is null or p_fraction_digits not between 0 and 6
     or (p_max_supply_minor_units is not null and p_max_supply_minor_units<=0) then
    raise exception 'invalid_currency_definition' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rim-currency-issuer:'||v_actor::text,0));
  select count(*) into v_count from rim_private.financial_currencies where issuer_user_id=v_actor;
  if v_count>=10 then raise exception 'currency_issuer_limit_reached' using errcode='23514'; end if;
  insert into rim_private.financial_currencies(
    currency_code,name,symbol,fraction_digits,status,issuer_user_id,max_supply_minor_units
  ) values(p_currency_code,trim(p_name),trim(p_symbol),p_fraction_digits,'active',v_actor,p_max_supply_minor_units);
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('issuer',v_actor,p_currency_code,'asset');
  return p_currency_code;
end;
$$;

create or replace function public.rim_finance_my_issued_currencies()
returns table(
  currency_code text,name text,symbol text,fraction_digits smallint,status text,
  allow_transfers boolean,allow_trading boolean,total_supply_minor_units bigint,max_supply_minor_units bigint
)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query
    select c.currency_code,c.name,c.symbol,c.fraction_digits,c.status,
      c.allow_transfers,c.allow_trading,c.total_supply_minor_units,c.max_supply_minor_units
    from rim_private.financial_currencies c
    where c.issuer_user_id=auth.uid()
    order by c.created_at desc,c.currency_code;
end;
$$;

create or replace function public.rim_finance_issue_my_currency(
  p_user_id uuid,p_currency_code text,p_amount_minor_units bigint,p_idempotency_key text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_issuer uuid; v_issuer_account uuid; v_recipient uuid;
  v_tx uuid; v_existing rim_private.financial_transactions%rowtype;
  v_hash text; v_supply bigint; v_cap bigint; v_new_supply numeric;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_user_id is null or p_currency_code is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_issuance_request' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users where id=p_user_id) then
    raise exception 'recipient_not_found' using errcode='P0002';
  end if;
  select issuer_user_id,total_supply_minor_units,max_supply_minor_units
    into v_issuer,v_supply,v_cap
    from rim_private.financial_currencies
    where currency_code=p_currency_code and status='active'
    for update;
  if not found then raise exception 'currency_not_active' using errcode='22023'; end if;
  if v_issuer is distinct from v_actor then
    raise exception 'currency_issuer_required' using errcode='42501';
  end if;
  v_hash:=md5(concat_ws('|','user-issuance',p_user_id::text,p_currency_code,p_amount_minor_units::text));
  select * into v_existing from rim_private.financial_transactions
    where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then
      return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true);
    end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;
  v_new_supply:=v_supply::numeric+p_amount_minor_units::numeric;
  if v_new_supply>9223372036854775807::numeric
     or (v_cap is not null and v_new_supply>v_cap::numeric) then
    raise exception 'currency_supply_cap_exceeded' using errcode='23514';
  end if;
  select id into v_issuer_account from rim_private.financial_accounts
    where owner_type='issuer' and owner_id=v_actor and currency_code=p_currency_code and account_type='asset'
    and status='active' for update;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',p_user_id,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_recipient from rim_private.financial_accounts
    where owner_type='user' and owner_id=p_user_id and currency_code=p_currency_code and account_type='liability'
    and status='active' for update;
  if v_issuer_account is null or v_recipient is null then
    raise exception 'financial_account_missing_or_inactive' using errcode='55000';
  end if;
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'issuance','Owner-issued private virtual currency')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions
      where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then
      return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true);
    end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_issuer_account,p_currency_code,'debit',p_amount_minor_units),
          (v_tx,v_recipient,p_currency_code,'credit',p_amount_minor_units);
  update rim_private.financial_currencies
    set total_supply_minor_units=v_new_supply::bigint,updated_at=now()
    where currency_code=p_currency_code;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,
    'new_supply_minor_units',v_new_supply::text);
end;
$$;

-- An owner can list only their own base currency. The quote asset must already
-- permit trading; an owner cannot silently opt another issuer's currency in.
create or replace function public.rim_exchange_create_market(p_base_currency_code text,p_quote_currency_code text)
returns uuid language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_market uuid; v_admin boolean;
  v_base rim_private.financial_currencies%rowtype;
  v_quote rim_private.financial_currencies%rowtype;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_base_currency_code is null or p_quote_currency_code is null
     or p_base_currency_code=p_quote_currency_code
     or p_base_currency_code in ('RUB','RUB-RIM') or p_quote_currency_code in ('RUB','RUB-RIM') then
    raise exception 'invalid_exchange_market' using errcode='22023';
  end if;
  select exists(select 1 from public.app_user_roles r
    where r.user_id=v_actor and r.role in ('admin','superadmin')) into v_admin;
  select * into v_base from rim_private.financial_currencies
    where currency_code=p_base_currency_code and status='active' for update;
  if not found then raise exception 'exchange_currency_not_active' using errcode='22023'; end if;
  select * into v_quote from rim_private.financial_currencies
    where currency_code=p_quote_currency_code and status='active' for update;
  if not found then raise exception 'exchange_currency_not_active' using errcode='22023'; end if;
  if not v_admin and v_base.issuer_user_id is distinct from v_actor then
    raise exception 'currency_issuer_or_exchange_admin_required' using errcode='42501';
  end if;
  if not v_admin and not v_quote.allow_trading then
    raise exception 'exchange_quote_currency_not_tradable' using errcode='55000';
  end if;
  if v_admin then
    update rim_private.financial_currencies set allow_trading=true,updated_at=now()
      where currency_code in (p_base_currency_code,p_quote_currency_code);
  else
    update rim_private.financial_currencies set allow_trading=true,updated_at=now()
      where currency_code=p_base_currency_code;
  end if;
  insert into rim_private.exchange_markets(base_currency_code,quote_currency_code,created_by)
    values(p_base_currency_code,p_quote_currency_code,v_actor)
    on conflict(base_currency_code,quote_currency_code) do update set
      status='active',updated_at=now()
    returning id into v_market;
  return v_market;
end;
$$;

revoke all on function public.rim_finance_create_my_currency(text,text,text,smallint,bigint) from public,anon,authenticated;
revoke all on function public.rim_finance_my_issued_currencies() from public,anon,authenticated;
revoke all on function public.rim_finance_issue_my_currency(uuid,text,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_exchange_create_market(text,text) from public,anon,authenticated;
grant execute on function public.rim_finance_create_my_currency(text,text,text,smallint,bigint) to authenticated;
grant execute on function public.rim_finance_my_issued_currencies() to authenticated;
grant execute on function public.rim_finance_issue_my_currency(uuid,text,bigint,text) to authenticated;
grant execute on function public.rim_exchange_create_market(text,text) to authenticated;

comment on function public.rim_finance_create_my_currency(text,text,text,smallint,bigint) is
  'Creates an owner-issued closed-loop virtual currency. Maximum 10 per authenticated issuer.';
comment on function public.rim_finance_issue_my_currency(uuid,text,bigint,text) is
  'Issues owner-controlled virtual currency to an RIM user with a balanced immutable ledger transaction and enforced supply cap.';
comment on function public.rim_exchange_create_market(text,text) is
  'Exchange admins may create approved markets; a currency issuer may list only their own base currency against an already tradable quote currency.';

commit;
