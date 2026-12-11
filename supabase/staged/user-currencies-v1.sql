-- STAGED ONLY — user-issued private virtual currencies.
-- Not an executable migration and not deployed to production.
-- Currency units remain internal to RIM; this does not create external money or redemption rights.
begin;

create or replace function public.rim_finance_create_my_currency(
  p_currency_code text,p_name text,p_symbol text,p_fraction_digits smallint default 2,
  p_max_supply_minor_units bigint default null
) returns text language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_count integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_currency_code is null or p_currency_code !~ '^[A-Z][A-Z0-9_-]{1,11}$'
     or p_name is null or char_length(trim(p_name)) not between 1 and 80
     or p_symbol is null or char_length(trim(p_symbol)) not between 1 and 12
     or p_fraction_digits not between 0 and 6
     or (p_max_supply_minor_units is not null and p_max_supply_minor_units<=0) then
    raise exception 'invalid_currency_definition' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text,0));
  select count(*) into v_count from rim_private.financial_currencies where issuer_user_id=v_actor;
  if v_count>=10 then raise exception 'currency_issuer_limit_reached' using errcode='23514'; end if;
  insert into rim_private.financial_currencies(
    currency_code,name,symbol,fraction_digits,status,issuer_user_id,max_supply_minor_units
  ) values(p_currency_code,trim(p_name),trim(p_symbol),p_fraction_digits,'active',v_actor,p_max_supply_minor_units);
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('central_bank',v_actor,p_currency_code,'asset');
  return p_currency_code;
end;
$$;

create or replace function public.rim_finance_my_issued_currencies()
returns table(
  currency_code text,name text,symbol text,fraction_digits smallint,status text,
  allow_transfers boolean,allow_trading boolean,total_supply_minor_units bigint,max_supply_minor_units bigint
) language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select c.currency_code,c.name,c.symbol,c.fraction_digits,c.status,
    c.allow_transfers,c.allow_trading,c.total_supply_minor_units,c.max_supply_minor_units
  from rim_private.financial_currencies c where c.issuer_user_id=auth.uid()
  order by c.created_at desc,c.currency_code;
end;
$$;

create or replace function public.rim_finance_issue_my_currency(
  p_user_id uuid,p_currency_code text,p_amount_minor_units bigint,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_issuer uuid; v_issuer_account uuid; v_recipient uuid;
  v_tx uuid; v_existing rim_private.financial_transactions%rowtype;
  v_hash text; v_supply bigint; v_cap bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_user_id is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_issuance_request' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users where id=p_user_id) then
    raise exception 'recipient_not_found' using errcode='P0002';
  end if;
  select issuer_user_id,total_supply_minor_units,max_supply_minor_units
    into v_issuer,v_supply,v_cap
    from rim_private.financial_currencies
    where currency_code=p_currency_code and status='active' for update;
  if not found then raise exception 'currency_not_active' using errcode='22023'; end if;
  if v_issuer is distinct from v_actor then
    raise exception 'currency_issuer_required' using errcode='42501';
  end if;
  v_hash:=md5(concat_ws('|','user-issuance',p_user_id::text,p_currency_code,p_amount_minor_units::text));
  select * into v_existing from rim_private.financial_transactions
    where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true); end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;
  if v_cap is not null and v_supply+p_amount_minor_units>v_cap then
    raise exception 'currency_supply_cap_exceeded' using errcode='23514';
  end if;
  select id into v_issuer_account from rim_private.financial_accounts
    where owner_type='central_bank' and owner_id=v_actor and currency_code=p_currency_code and account_type='asset' for update;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',p_user_id,p_currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_recipient from rim_private.financial_accounts
    where owner_type='user' and owner_id=p_user_id and currency_code=p_currency_code and account_type='liability' for update;
  if v_issuer_account is null or v_recipient is null then raise exception 'financial_account_missing' using errcode='55000'; end if;
  if not exists(select 1 from rim_private.financial_accounts where id=v_recipient and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'issuance','User-issued private virtual currency')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions
      where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    if v_existing.status='posted' then return jsonb_build_object('transaction_id',v_existing.id,'status','posted','replayed',true); end if;
    raise exception 'idempotent_transaction_not_posted' using errcode='55000';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_issuer_account,p_currency_code,'debit',p_amount_minor_units),
          (v_tx,v_recipient,p_currency_code,'credit',p_amount_minor_units);
  update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units+p_amount_minor_units,updated_at=now()
    where currency_code=p_currency_code;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,
    'new_supply_minor_units',v_supply+p_amount_minor_units);
end;
$$;

revoke all on function public.rim_finance_create_my_currency(text,text,text,smallint,bigint) from public,anon,authenticated;
revoke all on function public.rim_finance_my_issued_currencies() from public,anon,authenticated;
revoke all on function public.rim_finance_issue_my_currency(uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.rim_finance_create_my_currency(text,text,text,smallint,bigint) to authenticated;
grant execute on function public.rim_finance_my_issued_currencies() to authenticated;
grant execute on function public.rim_finance_issue_my_currency(uuid,text,bigint,text) to authenticated;

commit;
