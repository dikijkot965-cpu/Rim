-- STAGED ONLY — Bank deposit contracts backed by the RIM double-entry ledger.
-- This migration is deliberately kept under archive/unapplied until the production
-- schema baseline and PostgreSQL integration replay are approved. Do not db push it.
begin;

alter table rim_private.financial_transactions
  drop constraint if exists financial_transactions_transaction_type_check;
alter table rim_private.financial_transactions
  add constraint financial_transactions_transaction_type_check
  check (transaction_type in (
    'transfer','issuance','adjustment','exchange',
    'bank_deposit_open','bank_deposit_close'
  ));

create table if not exists rim_private.bank_deposit_contracts (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  product_id uuid not null references rim_private.bank_deposit_products(id) on delete restrict,
  customer_user_id uuid not null references auth.users(id) on delete restrict,
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  principal_minor_units bigint not null check (principal_minor_units > 0),
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_days integer not null check (term_days between 1 and 3650),
  day_count_basis smallint not null check (day_count_basis in (360,365,366)),
  compounding text not null check (compounding in ('simple','daily')),
  early_withdrawal_allowed boolean not null,
  early_withdrawal_penalty_basis_points integer not null check (early_withdrawal_penalty_basis_points between 0 and 10000),
  status text not null default 'active' check (status in ('active','closed')),
  opened_at timestamptz not null default clock_timestamp(),
  maturity_at timestamptz not null,
  opened_transaction_id uuid not null unique references rim_private.financial_transactions(id) on delete restrict,
  closed_transaction_id uuid unique references rim_private.financial_transactions(id) on delete restrict,
  closed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint bank_deposit_contract_close_state check (
    (status='active' and closed_transaction_id is null and closed_at is null)
    or (status='closed' and closed_transaction_id is not null and closed_at is not null)
  ),
  constraint bank_deposit_contract_maturity check (maturity_at > opened_at)
);
create index if not exists bank_deposit_contract_customer_history
  on rim_private.bank_deposit_contracts(customer_user_id,created_at desc,id desc);
create index if not exists bank_deposit_contract_bank_status
  on rim_private.bank_deposit_contracts(bank_id,status,maturity_at);

alter table rim_private.bank_deposit_contracts enable row level security;
revoke all on rim_private.bank_deposit_contracts from public,anon,authenticated;
grant select,insert,update,delete on rim_private.bank_deposit_contracts to service_role;


create or replace function rim_private.guard_rub_bank_deposit_product()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, rim_private
as $function$
begin
  if new.currency_code in ('RUB','RUB-RIM') then
    raise exception 'rub_bank_deposit_requires_external_settlement' using errcode='23514';
  end if;
  return new;
end;
$function$;
revoke all on function rim_private.guard_rub_bank_deposit_product() from public,anon,authenticated;
drop trigger if exists bank_deposit_products_reject_rub on rim_private.bank_deposit_products;
create trigger bank_deposit_products_reject_rub
before insert or update of currency_code on rim_private.bank_deposit_products
for each row execute function rim_private.guard_rub_bank_deposit_product();

create or replace function rim_private.round_half_even(p_value numeric)
returns bigint
language plpgsql immutable strict
set search_path = pg_catalog
as $function$
declare
  v_abs numeric := abs(p_value);
  v_floor numeric := floor(v_abs);
  v_fraction numeric := v_abs - v_floor;
  v_result numeric := v_floor;
begin
  if v_fraction > 0.5 or (v_fraction = 0.5 and mod(v_floor,2)=1) then
    v_result := v_result + 1;
  end if;
  return (case when p_value < 0 then -v_result else v_result end)::bigint;
end;
$function$;
revoke all on function rim_private.round_half_even(numeric) from public,anon,authenticated;

create or replace function public.rim_bank_open_deposit(
  p_product_id uuid,
  p_principal_minor_units bigint,
  p_idempotency_key text
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $function$
declare
  v_actor uuid := auth.uid();
  v_product rim_private.bank_deposit_products%rowtype;
  v_bank rim_private.banks%rowtype;
  v_wallet uuid;
  v_bank_liability uuid;
  v_tx uuid;
  v_contract uuid;
  v_existing rim_private.financial_transactions%rowtype;
  v_hash text;
  v_balance numeric;
  v_reserved numeric;
  v_key text;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_principal_minor_units is null or p_principal_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_bank_deposit_request' using errcode='22023';
  end if;

  v_key := 'bank-deposit-open:' || p_idempotency_key;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || v_key,0));
  v_hash := md5(concat_ws('|','bank_deposit_open',p_product_id::text,p_principal_minor_units::text));

  select * into v_existing from rim_private.financial_transactions
  where actor_user_id=v_actor and idempotency_key=v_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    select id into v_contract from rim_private.bank_deposit_contracts
    where opened_transaction_id=v_existing.id;
    if v_contract is null then raise exception 'bank_deposit_replay_incomplete' using errcode='55000'; end if;
    return v_contract;
  end if;

  select * into v_product from rim_private.bank_deposit_products
  where id=p_product_id and status='active' for share;
  if not found then raise exception 'bank_deposit_product_unavailable' using errcode='P0002'; end if;
  select * into v_bank from rim_private.banks where id=v_product.bank_id for share;
  if not found or v_bank.status<>'active' then
    raise exception 'bank_not_accepting_deposits' using errcode='55000';
  end if;
  if p_principal_minor_units < v_product.minimum_principal_minor_units
     or p_principal_minor_units > v_product.maximum_principal_minor_units then
    raise exception 'bank_deposit_amount_out_of_range' using errcode='22023';
  end if;
  if v_product.currency_code in ('RUB','RUB-RIM') then
    raise exception 'rub_bank_deposit_requires_external_settlement' using errcode='55000';
  end if;
  if not exists(select 1 from rim_private.financial_currencies
    where currency_code=v_product.currency_code and status='active') then
    raise exception 'bank_deposit_currency_unavailable' using errcode='55000';
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('user',v_actor,v_product.currency_code,'liability')
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_wallet from rim_private.financial_accounts
  where owner_type='user' and owner_id=v_actor and currency_code=v_product.currency_code
    and account_type='liability' for update;
  if v_wallet is null or not exists(select 1 from rim_private.financial_accounts where id=v_wallet and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;

  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_wallet;
  select coalesce(sum(amount_minor_units),0) into v_reserved
    from rim_private.financial_holds where account_id=v_wallet and status='active' and expires_at>now();
  if v_balance-v_reserved < p_principal_minor_units then
    raise exception 'insufficient_available_balance' using errcode='23514';
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('bank',v_product.bank_id,v_product.currency_code,'liability')
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_bank_liability from rim_private.financial_accounts
  where owner_type='bank' and owner_id=v_product.bank_id
    and currency_code=v_product.currency_code and account_type='liability' for update;

  insert into rim_private.financial_transactions(
    actor_user_id,idempotency_key,request_hash,transaction_type,description
  ) values(v_actor,v_key,v_hash,'bank_deposit_open','Bank deposit opened')
  returning id into v_tx;

  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
  values
    (v_tx,v_wallet,v_product.currency_code,'debit',p_principal_minor_units),
    (v_tx,v_bank_liability,v_product.currency_code,'credit',p_principal_minor_units);

  insert into rim_private.bank_deposit_contracts(
    bank_id,product_id,customer_user_id,currency_code,principal_minor_units,
    annual_rate_basis_points,term_days,day_count_basis,compounding,
    early_withdrawal_allowed,early_withdrawal_penalty_basis_points,
    opened_at,maturity_at,opened_transaction_id
  ) values (
    v_product.bank_id,v_product.id,v_actor,v_product.currency_code,p_principal_minor_units,
    v_product.annual_rate_basis_points,v_product.term_days,v_product.day_count_basis,
    v_product.compounding,v_product.early_withdrawal_allowed,
    v_product.early_withdrawal_penalty_basis_points,
    clock_timestamp(),clock_timestamp()+make_interval(days=>v_product.term_days),v_tx
  ) returning id into v_contract;

  update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=v_tx;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
  values(v_product.bank_id,v_actor,'deposit.opened','deposit_contract',v_contract,
    jsonb_build_object('currency_code',v_product.currency_code,'principal_minor_units',p_principal_minor_units,'transaction_id',v_tx));
  return v_contract;
end;
$function$;

create or replace function public.rim_bank_close_deposit(
  p_contract_id uuid,
  p_idempotency_key text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $function$
declare
  v_actor uuid := auth.uid();
  v_contract rim_private.bank_deposit_contracts%rowtype;
  v_wallet uuid;
  v_bank_liability uuid;
  v_bank_expense uuid;
  v_bank_income uuid;
  v_tx uuid;
  v_existing rim_private.financial_transactions%rowtype;
  v_hash text;
  v_key text;
  v_days integer;
  v_gross_interest bigint := 0;
  v_penalty bigint := 0;
  v_net_interest bigint := 0;
  v_compound_balance numeric;
  v_daily_interest bigint;
  v_total bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_contract_id is null or p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_bank_deposit_close_request' using errcode='22023';
  end if;

  v_key := 'bank-deposit-close:' || p_idempotency_key;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text || ':' || v_key,0));
  v_hash := md5(concat_ws('|','bank_deposit_close',p_contract_id::text));
  select * into v_existing from rim_private.financial_transactions
  where actor_user_id=v_actor and idempotency_key=v_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('transaction_id',v_existing.id,'status',v_existing.status,'replayed',true);
  end if;

  select * into v_contract from rim_private.bank_deposit_contracts
  where id=p_contract_id and customer_user_id=v_actor for update;
  if not found then raise exception 'bank_deposit_contract_not_found' using errcode='P0002'; end if;
  if v_contract.status<>'active' then raise exception 'bank_deposit_already_closed' using errcode='55000'; end if;
  if clock_timestamp()<v_contract.maturity_at and not v_contract.early_withdrawal_allowed then
    raise exception 'bank_deposit_not_matured' using errcode='55000';
  end if;

  v_days := greatest(0,least(v_contract.term_days,
    floor(extract(epoch from (least(clock_timestamp(),v_contract.maturity_at)-v_contract.opened_at))/86400)::integer));
  if v_contract.compounding='simple' then
    v_gross_interest := rim_private.round_half_even(
      v_contract.principal_minor_units::numeric * v_contract.annual_rate_basis_points * v_days
      / (10000::numeric * v_contract.day_count_basis)
    );
  else
    v_compound_balance := v_contract.principal_minor_units;
    for i in 1..v_days loop
      v_daily_interest := rim_private.round_half_even(
        v_compound_balance * v_contract.annual_rate_basis_points
        / (10000::numeric * v_contract.day_count_basis)
      );
      v_compound_balance := v_compound_balance + v_daily_interest;
    end loop;
    v_gross_interest := (v_compound_balance-v_contract.principal_minor_units)::bigint;
  end if;
  if clock_timestamp()<v_contract.maturity_at then
    v_penalty := rim_private.round_half_even(
      v_gross_interest::numeric * v_contract.early_withdrawal_penalty_basis_points / 10000
    );
  end if;
  v_net_interest := greatest(0,v_gross_interest-v_penalty);
  v_total := v_contract.principal_minor_units+v_net_interest;

  select id into v_wallet from rim_private.financial_accounts
  where owner_type='user' and owner_id=v_actor and currency_code=v_contract.currency_code
    and account_type='liability' for update;
  select id into v_bank_liability from rim_private.financial_accounts
  where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code
    and account_type='liability' for update;
  if v_wallet is null or v_bank_liability is null then raise exception 'bank_deposit_ledger_account_missing' using errcode='55000'; end if;
  if not exists(select 1 from rim_private.financial_accounts where id=v_wallet and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('bank',v_contract.bank_id,v_contract.currency_code,'expense')
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_bank_expense from rim_private.financial_accounts
  where owner_type='bank' and owner_id=v_contract.bank_id
    and currency_code=v_contract.currency_code and account_type='expense' for update;
  if v_penalty>0 then
    insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
    select id into v_bank_income from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_contract.bank_id
      and currency_code=v_contract.currency_code and account_type='income' for update;
  end if;

  insert into rim_private.financial_transactions(
    actor_user_id,idempotency_key,request_hash,transaction_type,description
  ) values(v_actor,v_key,v_hash,'bank_deposit_close','Bank deposit closed')
  returning id into v_tx;

  if v_gross_interest>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values
      (v_tx,v_bank_expense,v_contract.currency_code,'debit',v_gross_interest),
      (v_tx,v_bank_liability,v_contract.currency_code,'credit',v_gross_interest);
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
  values
    (v_tx,v_bank_liability,v_contract.currency_code,'debit',v_contract.principal_minor_units+v_gross_interest),
    (v_tx,v_wallet,v_contract.currency_code,'credit',v_total);
  if v_penalty>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_bank_income,v_contract.currency_code,'credit',v_penalty);
  end if;

  update rim_private.bank_deposit_contracts
  set status='closed',closed_transaction_id=v_tx,closed_at=clock_timestamp()
  where id=v_contract.id;
  update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=v_tx;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
  values(v_contract.bank_id,v_actor,'deposit.closed','deposit_contract',v_contract.id,
    jsonb_build_object('currency_code',v_contract.currency_code,'principal_minor_units',v_contract.principal_minor_units,
      'gross_interest_minor_units',v_gross_interest,'early_close_penalty_minor_units',v_penalty,
      'credited_minor_units',v_total,'transaction_id',v_tx));
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,
    'principal_minor_units',v_contract.principal_minor_units,'interest_minor_units',v_net_interest,
    'credited_minor_units',v_total);
end;
$function$;


create or replace function public.rim_bank_my_deposits(p_limit integer default 50)
returns table(
  contract_id uuid,bank_id uuid,bank_name text,product_id uuid,product_name text,
  currency_code text,currency_symbol text,fraction_digits smallint,
  principal_minor_units bigint,annual_rate_basis_points integer,
  opened_at timestamptz,maturity_at timestamptz,contract_status text,closed_at timestamptz
)
language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $function$
  select d.id,d.bank_id,b.name,d.product_id,p.name,d.currency_code,c.symbol,c.fraction_digits,
    d.principal_minor_units,d.annual_rate_basis_points,d.opened_at,d.maturity_at,d.status,d.closed_at
  from rim_private.bank_deposit_contracts d
  join rim_private.banks b on b.id=d.bank_id
  join rim_private.bank_deposit_products p on p.id=d.product_id
  join rim_private.financial_currencies c on c.currency_code=d.currency_code
  where d.customer_user_id=auth.uid()
  order by d.created_at desc,d.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$function$;

revoke all on function public.rim_bank_my_deposits(integer) from public,anon,authenticated;
grant execute on function public.rim_bank_my_deposits(integer) to authenticated;
revoke all on function public.rim_bank_open_deposit(uuid,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_bank_close_deposit(uuid,text) from public,anon,authenticated;
grant execute on function public.rim_bank_open_deposit(uuid,bigint,text) to authenticated;
grant execute on function public.rim_bank_close_deposit(uuid,text) to authenticated;

comment on function public.rim_bank_my_deposits(integer) is
  'Returns only the authenticated customer own deposit contracts with bank and currency display metadata.';
comment on table rim_private.bank_deposit_contracts is
  'Bank deposit contracts funded and closed through immutable double-entry financial journal entries.';
comment on function public.rim_bank_open_deposit(uuid,bigint,text) is
  'Opens a customer deposit atomically: locks available wallet funds, posts a balanced journal and records the contract.';
comment on function public.rim_bank_close_deposit(uuid,text) is
  'Closes a matured or contractually early-withdrawable deposit and credits principal plus net interest atomically.';

commit;
