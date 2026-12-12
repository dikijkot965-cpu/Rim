-- STAGED ONLY — bank contracts v1; full local Supabase replay is required before promotion.
-- This file is intentionally outside supabase/migrations until CLI-generated migration,
-- isolated replay, production schema parity and the db_push_allowed gate are approved.
-- Virtual RIM balances only. No external deposits, cash withdrawals or payment rails.

begin;

create table if not exists rim_private.bank_deposit_contracts (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  product_id uuid not null references rim_private.bank_deposit_products(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  principal_minor_units bigint not null check (principal_minor_units > 0),
  -- Contract terms are snapshotted at opening; later product edits must not
  -- retroactively change an existing customer's rate, maturity or exit rules.
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_days integer not null check (term_days between 1 and 3650),
  day_count_basis smallint not null check (day_count_basis in (360,365,366)),
  compounding text not null check (compounding in ('simple','daily')),
  early_withdrawal_allowed boolean not null,
  early_withdrawal_penalty_basis_points integer not null check (early_withdrawal_penalty_basis_points between 0 and 10000),
  status text not null default 'active' check (status in ('active','closed')),
  opened_at timestamptz not null default now(),
  maturity_at timestamptz not null,
  closed_at timestamptz,
  accrued_interest_minor_units bigint not null default 0 check (accrued_interest_minor_units >= 0),
  penalty_minor_units bigint not null default 0 check (penalty_minor_units >= 0),
  payout_minor_units bigint,
  opening_transaction_id uuid not null unique references rim_private.financial_transactions(id) on delete restrict,
  closing_transaction_id uuid unique references rim_private.financial_transactions(id) on delete restrict,
  constraint bank_deposit_contract_close_state check (
    (status='active' and closed_at is null and closing_transaction_id is null and payout_minor_units is null)
    or (status='closed' and closed_at is not null and closing_transaction_id is not null and payout_minor_units is not null)
  )
);
create index if not exists bank_deposit_contracts_user_idx
  on rim_private.bank_deposit_contracts(user_id,status,opened_at desc);
create index if not exists bank_deposit_contracts_bank_idx
  on rim_private.bank_deposit_contracts(bank_id,status,opened_at desc);

create table if not exists rim_private.bank_loan_applications (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  product_id uuid not null references rim_private.bank_loan_products(id) on delete restrict,
  applicant_user_id uuid not null references auth.users(id) on delete restrict,
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  requested_principal_minor_units bigint not null check (requested_principal_minor_units > 0),
  -- Freeze the terms shown to the applicant; product edits while review is pending
  -- must not silently change the offer being considered.
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_months integer not null check (term_months between 1 and 360),
  repayment_method text not null check (repayment_method in ('annuity','equal_principal')),
  early_repayment_allowed boolean not null,
  origination_fee_basis_points integer not null check (origination_fee_basis_points between 0 and 10000),
  late_fee_basis_points integer not null check (late_fee_basis_points between 0 and 10000),
  maximum_late_fee_minor_units bigint not null check (maximum_late_fee_minor_units >= 0),
  first_due_at date not null,
  status text not null default 'pending' check (status in ('pending','approved','declined','cancelled')),
  review_note text not null default '' check (char_length(review_note) <= 1000),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(applicant_user_id,idempotency_key)
);
create index if not exists bank_loan_applications_user_idx
  on rim_private.bank_loan_applications(applicant_user_id,status,created_at desc);
create index if not exists bank_loan_applications_bank_idx
  on rim_private.bank_loan_applications(bank_id,status,created_at);

create table if not exists rim_private.bank_loan_contracts (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references rim_private.bank_loan_applications(id) on delete restrict,
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  product_id uuid not null references rim_private.bank_loan_products(id) on delete restrict,
  borrower_user_id uuid not null references auth.users(id) on delete restrict,
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  original_principal_minor_units bigint not null check (original_principal_minor_units > 0),
  outstanding_principal_minor_units bigint not null check (outstanding_principal_minor_units >= 0),
  total_interest_minor_units bigint not null check (total_interest_minor_units >= 0),
  origination_fee_minor_units bigint not null default 0 check (origination_fee_minor_units >= 0),
  -- Final accepted terms are retained independently of the mutable product row.
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_months integer not null check (term_months between 1 and 360),
  repayment_method text not null check (repayment_method in ('annuity','equal_principal')),
  early_repayment_allowed boolean not null,
  origination_fee_basis_points integer not null check (origination_fee_basis_points between 0 and 10000),
  late_fee_basis_points integer not null check (late_fee_basis_points between 0 and 10000),
  maximum_late_fee_minor_units bigint not null check (maximum_late_fee_minor_units >= 0),
  status text not null default 'active' check (status in ('active','paid','cancelled')),
  first_due_at date not null,
  maturity_at date not null,
  disbursement_transaction_id uuid not null unique references rim_private.financial_transactions(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bank_loan_contracts_borrower_idx
  on rim_private.bank_loan_contracts(borrower_user_id,status,created_at desc);
create index if not exists bank_loan_contracts_bank_idx
  on rim_private.bank_loan_contracts(bank_id,status,created_at desc);

create table if not exists rim_private.bank_loan_installments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references rim_private.bank_loan_contracts(id) on delete restrict,
  sequence integer not null check (sequence between 1 and 360),
  due_at date not null,
  principal_due_minor_units bigint not null check (principal_due_minor_units > 0),
  interest_due_minor_units bigint not null check (interest_due_minor_units >= 0),
  principal_paid_minor_units bigint not null default 0 check (principal_paid_minor_units >= 0),
  interest_paid_minor_units bigint not null default 0 check (interest_paid_minor_units >= 0),
  late_fee_assessed_minor_units bigint not null default 0 check (late_fee_assessed_minor_units >= 0),
  late_fee_paid_minor_units bigint not null default 0 check (late_fee_paid_minor_units >= 0),
  status text not null default 'pending' check (status in ('pending','partial','paid')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(contract_id,sequence),
  check (principal_paid_minor_units <= principal_due_minor_units),
  check (interest_paid_minor_units <= interest_due_minor_units),
  check (late_fee_paid_minor_units <= late_fee_assessed_minor_units)
);
create index if not exists bank_loan_installments_due_idx
  on rim_private.bank_loan_installments(contract_id,due_at,sequence) where status <> 'paid';

alter table rim_private.bank_deposit_contracts enable row level security;
alter table rim_private.bank_loan_applications enable row level security;
alter table rim_private.bank_loan_contracts enable row level security;
alter table rim_private.bank_loan_installments enable row level security;
revoke all on rim_private.bank_deposit_contracts,rim_private.bank_loan_applications,
  rim_private.bank_loan_contracts,rim_private.bank_loan_installments
  from public,anon,authenticated;

create or replace function rim_private.bank_round_half_even(p_value numeric)
returns bigint language plpgsql immutable
set search_path = pg_catalog
as $$
declare v_floor numeric; v_fraction numeric;
begin
  if p_value is null then raise exception 'rounding_value_required' using errcode='22023'; end if;
  v_floor := floor(p_value);
  v_fraction := p_value-v_floor;
  if v_fraction > 0.5 or (v_fraction = 0.5 and mod(v_floor,2)=1) then
    v_floor := v_floor+1;
  end if;
  if v_floor > 9223372036854775807::numeric or v_floor < -9223372036854775808::numeric then
    raise exception 'money_amount_overflow' using errcode='22003';
  end if;
  return v_floor::bigint;
end;
$$;

create or replace function rim_private.bank_build_loan_schedule(
  p_principal bigint,p_annual_rate_basis_points integer,p_term_months integer,
  p_repayment_method text,p_first_due_at date
) returns jsonb language plpgsql immutable
set search_path = pg_catalog, rim_private
as $$
declare
  v_rate numeric;
  v_growth numeric;
  v_payment bigint;
  v_equal_principal bigint;
  v_balance bigint := p_principal;
  v_interest bigint;
  v_principal bigint;
  v_total bigint;
  v_schedule jsonb := '[]'::jsonb;
  v_total_interest bigint := 0;
  i integer;
begin
  if p_principal is null or p_principal<=0 or p_annual_rate_basis_points not between 0 and 100000
     or p_term_months not between 1 and 360 or p_repayment_method not in ('annuity','equal_principal')
     or p_first_due_at is null then
    raise exception 'invalid_loan_schedule_input' using errcode='22023';
  end if;
  v_rate := p_annual_rate_basis_points::numeric/120000;
  if p_repayment_method='annuity' then
    if v_rate=0 then
      v_payment := ceil(p_principal::numeric/p_term_months)::bigint;
    else
      v_growth := power(1+v_rate,p_term_months);
      v_payment := rim_private.bank_round_half_even(
        p_principal::numeric*v_rate*v_growth/(v_growth-1)
      );
    end if;
  else
    v_payment := 0;
  end if;
  v_equal_principal := ceil(p_principal::numeric/p_term_months)::bigint;
  for i in 1..p_term_months loop
    exit when v_balance=0;
    v_interest := rim_private.bank_round_half_even(v_balance::numeric*v_rate);
    if i=p_term_months then
      v_principal := v_balance;
    elsif p_repayment_method='equal_principal' then
      v_principal := least(v_balance,v_equal_principal);
    else
      v_principal := least(v_balance,v_payment-v_interest);
    end if;
    if v_principal<=0 then raise exception 'loan_schedule_does_not_amortize' using errcode='22023'; end if;
    v_total := v_principal+v_interest;
    v_balance := v_balance-v_principal;
    v_total_interest := v_total_interest+v_interest;
    v_schedule := v_schedule || jsonb_build_array(jsonb_build_object(
      'sequence',i,
      'due_at',(p_first_due_at::timestamp+make_interval(months=>i-1))::date,
      'principal_minor_units',v_principal,
      'interest_minor_units',v_interest,
      'total_minor_units',v_total
    ));
  end loop;
  if v_balance<>0 then raise exception 'loan_schedule_unamortized' using errcode='23514'; end if;
  return jsonb_build_object('installments',v_schedule,'total_interest_minor_units',v_total_interest);
end;
$$;

create or replace function public.rim_bank_open_deposit(
  p_product_id uuid,p_amount_minor_units bigint,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_product rim_private.bank_deposit_products%rowtype;
  v_currency rim_private.financial_currencies%rowtype;
  v_user_account uuid; v_bank_account uuid; v_tx uuid; v_existing rim_private.financial_transactions%rowtype;
  v_contract uuid; v_contract_status text; v_hash text; v_balance numeric; v_reserved numeric;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_deposit_request' using errcode='22023';
  end if;
  v_hash:=md5(concat_ws('|','bank-deposit-open',p_product_id::text,p_amount_minor_units::text));
  select * into v_existing from rim_private.financial_transactions
    where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    select id,status into v_contract,v_contract_status from rim_private.bank_deposit_contracts where opening_transaction_id=v_existing.id;
    if v_contract is not null then return jsonb_build_object('contract_id',v_contract,'status',v_contract_status,'replayed',true); end if;
    raise exception 'idempotent_deposit_incomplete' using errcode='55000';
  end if;
  -- Lock the product row before the second idempotency read. Concurrent retries
  -- that waited behind the original command must see its committed transaction,
  -- even if the product was paused immediately afterwards.
  select p.* into v_product from rim_private.bank_deposit_products p
    where p.id=p_product_id for update;
  if not found then raise exception 'deposit_product_not_available' using errcode='P0002'; end if;
  select * into v_existing from rim_private.financial_transactions
    where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    select id,status into v_contract,v_contract_status from rim_private.bank_deposit_contracts
      where opening_transaction_id=v_existing.id;
    if v_contract is not null then
      return jsonb_build_object('contract_id',v_contract,'status',v_contract_status,'replayed',true);
    end if;
    raise exception 'idempotent_deposit_incomplete' using errcode='55000';
  end if;
  if v_product.status<>'active' then raise exception 'deposit_product_not_available' using errcode='P0002'; end if;
  perform 1 from rim_private.banks where id=v_product.bank_id and status='active' for share;
  if not found then raise exception 'deposit_product_not_available' using errcode='P0002'; end if;
  if p_amount_minor_units not between v_product.minimum_principal_minor_units and v_product.maximum_principal_minor_units then
    raise exception 'deposit_amount_outside_product_limits' using errcode='22023';
  end if;
  select * into v_currency from rim_private.financial_currencies
    where currency_code=v_product.currency_code and status='active' and allow_transfers for update;
  if not found then raise exception 'deposit_currency_not_available' using errcode='55000'; end if;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,v_product.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_product.bank_id,v_product.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_user_account from rim_private.financial_accounts
    where owner_type='user' and owner_id=v_actor and currency_code=v_product.currency_code and account_type='liability';
  select id into v_bank_account from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_product.bank_id and currency_code=v_product.currency_code and account_type='liability';
  perform id from rim_private.financial_accounts where id in (v_user_account,v_bank_account) order by id for update;
  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_user_account;
  select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
    where account_id=v_user_account and status='active' and expires_at>now();
  if v_balance-v_reserved<p_amount_minor_units then raise exception 'insufficient_available_balance' using errcode='23514'; end if;
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'adjustment','Bank deposit opened')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions
      where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    select id,status into v_contract,v_contract_status from rim_private.bank_deposit_contracts where opening_transaction_id=v_existing.id;
    if v_contract is not null then return jsonb_build_object('contract_id',v_contract,'status',v_contract_status,'replayed',true); end if;
    raise exception 'idempotent_deposit_incomplete' using errcode='55000';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_user_account,v_product.currency_code,'debit',p_amount_minor_units),
          (v_tx,v_bank_account,v_product.currency_code,'credit',p_amount_minor_units);
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  insert into rim_private.bank_deposit_contracts(
    bank_id,product_id,user_id,currency_code,principal_minor_units,
    annual_rate_basis_points,term_days,day_count_basis,compounding,
    early_withdrawal_allowed,early_withdrawal_penalty_basis_points,
    maturity_at,opening_transaction_id
  ) values(v_product.bank_id,p_product_id,v_actor,v_product.currency_code,p_amount_minor_units,
    v_product.annual_rate_basis_points,v_product.term_days,v_product.day_count_basis,
    v_product.compounding,v_product.early_withdrawal_allowed,
    v_product.early_withdrawal_penalty_basis_points,
    now()+make_interval(days=>v_product.term_days),v_tx) returning id into v_contract;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_product.bank_id,v_actor,'deposit.opened','deposit_contract',v_contract,
      jsonb_build_object('currency_code',v_product.currency_code,'principal_minor_units',p_amount_minor_units));
  return jsonb_build_object('contract_id',v_contract,'status','active','replayed',false);
end;
$$;

create or replace function public.rim_bank_my_deposits()
returns table(
  contract_id uuid,bank_id uuid,bank_name text,product_id uuid,product_name text,currency_code text,
  fraction_digits smallint,principal_minor_units bigint,status text,opened_at timestamptz,maturity_at timestamptz,
  accrued_interest_minor_units bigint,penalty_minor_units bigint,payout_minor_units bigint
) language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select d.id,d.bank_id,b.name,d.product_id,p.name,d.currency_code,c.fraction_digits,
    d.principal_minor_units,d.status,d.opened_at,d.maturity_at,d.accrued_interest_minor_units,
    d.penalty_minor_units,d.payout_minor_units
  from rim_private.bank_deposit_contracts d
  join rim_private.banks b on b.id=d.bank_id
  join rim_private.bank_deposit_products p on p.id=d.product_id
  join rim_private.financial_currencies c on c.currency_code=d.currency_code
  where d.user_id=auth.uid() order by d.opened_at desc,d.id;
end;
$$;

create or replace function public.rim_bank_close_deposit(
  p_contract_id uuid,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_contract rim_private.bank_deposit_contracts%rowtype;
  v_product rim_private.bank_deposit_products%rowtype; v_user_account uuid; v_bank_account uuid;
  v_expense_account uuid; v_income_account uuid; v_tx uuid; v_existing rim_private.financial_transactions%rowtype;
  v_days integer; v_interest bigint:=0; v_balance bigint; v_penalty bigint:=0; v_payout bigint; v_hash text;
  i integer; v_factor numeric;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_contract_id is null or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_deposit_close_request' using errcode='22023';
  end if;
  select * into v_contract from rim_private.bank_deposit_contracts
    where id=p_contract_id and user_id=v_actor for update;
  if not found then raise exception 'deposit_contract_not_found' using errcode='P0002'; end if;
  if v_contract.status='closed' then
    return jsonb_build_object('contract_id',v_contract.id,'status','closed',
      'payout_minor_units',v_contract.payout_minor_units,'replayed',true);
  end if;
  -- Use the immutable terms accepted when this contract was opened. The
  -- catalogue row may have changed since then and is not contract authority.
  -- Count complete elapsed 24-hour periods, not calendar-date boundaries.
  -- A deposit opened shortly before midnight must not mature at the next midnight.
  v_days:=least(v_contract.term_days,greatest(0,
    floor(extract(epoch from (least(now(),v_contract.maturity_at)-v_contract.opened_at))/86400)::integer
  ));
  if v_days<v_contract.term_days and not v_contract.early_withdrawal_allowed then
    raise exception 'early_deposit_withdrawal_not_allowed' using errcode='55000';
  end if;
  if v_contract.compounding='daily' then
    v_balance:=v_contract.principal_minor_units;
    for i in 1..v_days loop
      v_factor:=10000::numeric*v_contract.day_count_basis+v_contract.annual_rate_basis_points;
      v_balance:=rim_private.bank_round_half_even(v_balance::numeric*v_factor/(10000::numeric*v_contract.day_count_basis));
    end loop;
    v_interest:=greatest(0,v_balance-v_contract.principal_minor_units);
  else
    v_interest:=rim_private.bank_round_half_even(
      v_contract.principal_minor_units::numeric*v_contract.annual_rate_basis_points*v_days/
      (10000::numeric*v_contract.day_count_basis)
    );
  end if;
  if v_days<v_contract.term_days then
    v_penalty:=rim_private.bank_round_half_even(v_interest::numeric*v_contract.early_withdrawal_penalty_basis_points/10000);
  end if;
  v_payout:=v_contract.principal_minor_units+v_interest-v_penalty;
  v_hash:=md5(concat_ws('|','bank-deposit-close',p_contract_id::text,v_payout::text));
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,v_contract.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'expense')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_user_account from rim_private.financial_accounts where owner_type='user' and owner_id=v_actor and currency_code=v_contract.currency_code and account_type='liability';
  select id into v_bank_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='liability';
  select id into v_expense_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='expense';
  select id into v_income_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='income';
  perform id from rim_private.financial_accounts where id in (v_user_account,v_bank_account,v_expense_account,v_income_account) order by id for update;
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'adjustment','Bank deposit closed')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    select id into v_tx from rim_private.bank_deposit_contracts where id=p_contract_id and closing_transaction_id=v_existing.id;
    if v_tx is null then raise exception 'idempotent_deposit_close_incomplete' using errcode='55000'; end if;
    return jsonb_build_object('contract_id',p_contract_id,'status','closed','payout_minor_units',v_payout,'replayed',true);
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_bank_account,v_contract.currency_code,'debit',v_contract.principal_minor_units),
          (v_tx,v_user_account,v_contract.currency_code,'credit',v_payout);
  -- Ledger entries require strictly positive amounts. A zero-rate or rounded-to-zero
  -- deposit must still close successfully without inserting a zero-value expense row.
  if v_interest>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_expense_account,v_contract.currency_code,'debit',v_interest);
  end if;
  if v_penalty>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_income_account,v_contract.currency_code,'credit',v_penalty);
  end if;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units+v_interest,updated_at=now()
    where currency_code=v_contract.currency_code
      and (max_supply_minor_units is null or total_supply_minor_units+v_interest<=max_supply_minor_units);
  if not found then raise exception 'currency_supply_cap_exceeded' using errcode='23514'; end if;
  update rim_private.bank_deposit_contracts set status='closed',closed_at=now(),
    accrued_interest_minor_units=v_interest,penalty_minor_units=v_penalty,payout_minor_units=v_payout,
    closing_transaction_id=v_tx where id=p_contract_id;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_contract.bank_id,v_actor,'deposit.closed','deposit_contract',p_contract_id,
      jsonb_build_object('interest_minor_units',v_interest,'penalty_minor_units',v_penalty,'payout_minor_units',v_payout));
  return jsonb_build_object('contract_id',p_contract_id,'status','closed','payout_minor_units',v_payout,'replayed',false);
end;
$$;

create or replace function public.rim_bank_apply_for_loan(
  p_product_id uuid,p_amount_minor_units bigint,p_first_due_at date,p_idempotency_key text
) returns uuid language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_product rim_private.bank_loan_products%rowtype;
  v_id uuid; v_hash text; v_existing rim_private.bank_loan_applications%rowtype;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_first_due_at is null or p_first_due_at<current_date
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_loan_application' using errcode='22023';
  end if;
  v_hash:=md5(concat_ws('|','bank-loan-application',p_product_id::text,p_amount_minor_units::text,p_first_due_at::text));
  select * into v_existing from rim_private.bank_loan_applications
    where applicant_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return v_existing.id;
  end if;
  -- Serialize duplicate submissions on the product row, then recheck the
  -- idempotency record before evaluating mutable catalogue availability.
  select p.* into v_product from rim_private.bank_loan_products p
    where p.id=p_product_id for update;
  if not found then raise exception 'loan_product_not_available' using errcode='P0002'; end if;
  select * into v_existing from rim_private.bank_loan_applications
    where applicant_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return v_existing.id;
  end if;
  if v_product.status<>'active' then raise exception 'loan_product_not_available' using errcode='P0002'; end if;
  perform 1 from rim_private.banks where id=v_product.bank_id and status='active' for share;
  if not found then raise exception 'loan_product_not_available' using errcode='P0002'; end if;
  if p_amount_minor_units not between v_product.minimum_principal_minor_units and v_product.maximum_principal_minor_units then
    raise exception 'loan_amount_outside_product_limits' using errcode='22023';
  end if;
  if not exists(select 1 from rim_private.financial_currencies where currency_code=v_product.currency_code and status='active') then
    raise exception 'loan_currency_not_available' using errcode='55000';
  end if;

  insert into rim_private.bank_loan_applications(bank_id,product_id,applicant_user_id,currency_code,
    requested_principal_minor_units,annual_rate_basis_points,term_months,repayment_method,early_repayment_allowed,
    origination_fee_basis_points,late_fee_basis_points,maximum_late_fee_minor_units,
    first_due_at,idempotency_key,request_hash)
    values(v_product.bank_id,p_product_id,v_actor,v_product.currency_code,p_amount_minor_units,
      v_product.annual_rate_basis_points,v_product.term_months,v_product.repayment_method,v_product.early_repayment_allowed,
      v_product.origination_fee_basis_points,v_product.late_fee_basis_points,
      v_product.maximum_late_fee_minor_units,p_first_due_at,p_idempotency_key,v_hash)
    on conflict(applicant_user_id,idempotency_key) do nothing returning id into v_id;
  if v_id is null then
    select * into v_existing from rim_private.bank_loan_applications where applicant_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return v_existing.id;
  end if;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_product.bank_id,v_actor,'loan.application_submitted','loan_application',v_id,
      jsonb_build_object('requested_principal_minor_units',p_amount_minor_units,'currency_code',v_product.currency_code));
  return v_id;
end;
$$;

create or replace function public.rim_bank_my_loan_applications()
returns table(application_id uuid,bank_id uuid,bank_name text,product_id uuid,product_name text,
  currency_code text,fraction_digits smallint,requested_principal_minor_units bigint,first_due_at date,
  application_status text,review_note text,created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select a.id,a.bank_id,b.name,a.product_id,p.name,a.currency_code,c.fraction_digits,
    a.requested_principal_minor_units,a.first_due_at,a.status,a.review_note,a.created_at
  from rim_private.bank_loan_applications a join rim_private.banks b on b.id=a.bank_id
  join rim_private.bank_loan_products p on p.id=a.product_id
  join rim_private.financial_currencies c on c.currency_code=a.currency_code
  where a.applicant_user_id=auth.uid() order by a.created_at desc,a.id;
end;
$$;

create or replace function public.rim_bank_list_loan_applications(p_bank_id uuid)
returns table(application_id uuid,applicant_user_id uuid,product_id uuid,product_name text,
  currency_code text,fraction_digits smallint,requested_principal_minor_units bigint,first_due_at date,
  application_status text,review_note text,created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','credit_manager','analyst','auditor']::text[]) then
    raise exception 'bank_application_review_required' using errcode='42501';
  end if;
  return query select a.id,a.applicant_user_id,a.product_id,p.name,a.currency_code,c.fraction_digits,
    a.requested_principal_minor_units,a.first_due_at,a.status,a.review_note,a.created_at
  from rim_private.bank_loan_applications a join rim_private.bank_loan_products p on p.id=a.product_id
  join rim_private.financial_currencies c on c.currency_code=a.currency_code
  where a.bank_id=p_bank_id order by a.created_at,a.id;
end;
$$;

create or replace function public.rim_bank_review_loan_application(
  p_application_id uuid,p_decision text,p_note text,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_app rim_private.bank_loan_applications%rowtype;
  v_product rim_private.bank_loan_products%rowtype; v_schedule jsonb; v_contract uuid;
  v_user_account uuid; v_bank_asset_account uuid; v_bank_income_account uuid; v_tx uuid; v_existing rim_private.financial_transactions%rowtype;
  v_hash text; v_supply bigint; v_cap bigint; v_item jsonb; v_origination_fee bigint; v_net_disbursement bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_application_id is null or p_decision not in ('approve','decline')
     or char_length(coalesce(p_note,''))>1000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_loan_review' using errcode='22023';
  end if;
  select * into v_app from rim_private.bank_loan_applications where id=p_application_id for update;
  if not found then raise exception 'loan_application_not_found' using errcode='P0002'; end if;
  if not rim_private.bank_has_permission(v_app.bank_id,array['owner','chair','director','credit_manager']::text[]) then
    raise exception 'bank_credit_management_required' using errcode='42501';
  end if;
  if v_app.status<>'pending' then
    if v_app.status='approved' and p_decision='approve' then
      select id into v_contract from rim_private.bank_loan_contracts where application_id=p_application_id;
      return jsonb_build_object('application_id',p_application_id,'contract_id',v_contract,'status','approved','replayed',true);
    elsif v_app.status='declined' and p_decision='decline' then
      return jsonb_build_object('application_id',p_application_id,'status','declined','replayed',true);
    end if;
    raise exception 'loan_application_already_reviewed' using errcode='55000';
  end if;
  if p_decision='decline' then
    update rim_private.bank_loan_applications set status='declined',review_note=coalesce(p_note,''),reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
      where id=p_application_id;
    insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
      values(v_app.bank_id,v_actor,'loan.application_declined','loan_application',p_application_id,jsonb_build_object('note',coalesce(p_note,'')));
    return jsonb_build_object('application_id',p_application_id,'status','declined','replayed',false);
  end if;
  select * into v_product from rim_private.bank_loan_products
    where id=v_app.product_id and status='active' for update;
  if not found or not exists(select 1 from rim_private.banks where id=v_app.bank_id and status='active') then
    raise exception 'loan_product_not_available' using errcode='55000';
  end if;
  v_schedule:=rim_private.bank_build_loan_schedule(v_app.requested_principal_minor_units,
    v_app.annual_rate_basis_points,v_app.term_months,v_app.repayment_method,v_app.first_due_at);
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_app.applicant_user_id,v_app.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_app.bank_id,v_app.currency_code,'asset')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_app.bank_id,v_app.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_user_account from rim_private.financial_accounts where owner_type='user' and owner_id=v_app.applicant_user_id and currency_code=v_app.currency_code and account_type='liability';
  select id into v_bank_asset_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_app.bank_id and currency_code=v_app.currency_code and account_type='asset';
  select id into v_bank_income_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_app.bank_id and currency_code=v_app.currency_code and account_type='income';
  perform id from rim_private.financial_accounts where id in (v_user_account,v_bank_asset_account,v_bank_income_account) order by id for update;
  select total_supply_minor_units,max_supply_minor_units into v_supply,v_cap from rim_private.financial_currencies
    where currency_code=v_app.currency_code and status='active' for update;
  if v_cap is not null and v_supply+v_app.requested_principal_minor_units>v_cap then
    raise exception 'currency_supply_cap_exceeded' using errcode='23514';
  end if;
  v_origination_fee:=rim_private.bank_round_half_even(
    v_app.requested_principal_minor_units::numeric*v_app.origination_fee_basis_points/10000
  );
  if v_origination_fee>=v_app.requested_principal_minor_units then
    raise exception 'loan_origination_fee_exceeds_principal' using errcode='22023';
  end if;
  v_net_disbursement:=v_app.requested_principal_minor_units-v_origination_fee;
  v_hash:=md5(concat_ws('|','bank-loan-disbursement',p_application_id::text,v_app.requested_principal_minor_units::text));
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'adjustment','Bank loan disbursement')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    select id into v_contract from rim_private.bank_loan_contracts where disbursement_transaction_id=v_existing.id;
    if v_contract is not null then return jsonb_build_object('application_id',p_application_id,'contract_id',v_contract,'status','approved','replayed',true); end if;
    raise exception 'idempotent_loan_disbursement_incomplete' using errcode='55000';
  end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_bank_asset_account,v_app.currency_code,'debit',v_app.requested_principal_minor_units),
          (v_tx,v_user_account,v_app.currency_code,'credit',v_net_disbursement);
  if v_origination_fee>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_bank_income_account,v_app.currency_code,'credit',v_origination_fee);
  end if;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  update rim_private.financial_currencies set total_supply_minor_units=total_supply_minor_units+v_app.requested_principal_minor_units,updated_at=now()
    where currency_code=v_app.currency_code;
  insert into rim_private.bank_loan_contracts(application_id,bank_id,product_id,borrower_user_id,currency_code,
    original_principal_minor_units,outstanding_principal_minor_units,total_interest_minor_units,origination_fee_minor_units,
    annual_rate_basis_points,term_months,repayment_method,early_repayment_allowed,origination_fee_basis_points,
    late_fee_basis_points,maximum_late_fee_minor_units,
    first_due_at,maturity_at,disbursement_transaction_id)
  values(p_application_id,v_app.bank_id,v_app.product_id,v_app.applicant_user_id,v_app.currency_code,
    v_app.requested_principal_minor_units,v_app.requested_principal_minor_units,
    (v_schedule->>'total_interest_minor_units')::bigint,v_origination_fee,
    v_app.annual_rate_basis_points,v_app.term_months,v_app.repayment_method,v_app.early_repayment_allowed,
    v_app.origination_fee_basis_points,v_app.late_fee_basis_points,v_app.maximum_late_fee_minor_units,
    v_app.first_due_at,
    ((v_app.first_due_at::timestamp+make_interval(months=>v_app.term_months-1))::date),v_tx)
  returning id into v_contract;
  for v_item in select value from jsonb_array_elements(v_schedule->'installments') loop
    insert into rim_private.bank_loan_installments(contract_id,sequence,due_at,principal_due_minor_units,interest_due_minor_units)
    values(v_contract,(v_item->>'sequence')::integer,(v_item->>'due_at')::date,
      (v_item->>'principal_minor_units')::bigint,(v_item->>'interest_minor_units')::bigint);
  end loop;
  update rim_private.bank_loan_applications set status='approved',review_note=coalesce(p_note,''),reviewed_by=v_actor,reviewed_at=now(),updated_at=now()
    where id=p_application_id;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_app.bank_id,v_actor,'loan.disbursed','loan_contract',v_contract,
      jsonb_build_object('application_id',p_application_id,'principal_minor_units',v_app.requested_principal_minor_units));
  return jsonb_build_object('application_id',p_application_id,'contract_id',v_contract,'status','approved',
    'disbursed_minor_units',v_net_disbursement,'origination_fee_minor_units',v_origination_fee,'replayed',false);
end;
$$;

create or replace function public.rim_bank_my_loans()
returns table(contract_id uuid,bank_id uuid,bank_name text,product_id uuid,product_name text,
  currency_code text,fraction_digits smallint,original_principal_minor_units bigint,
  outstanding_principal_minor_units bigint,total_interest_minor_units bigint,origination_fee_minor_units bigint,
  loan_status text,first_due_at date,maturity_at date,created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select l.id,l.bank_id,b.name,l.product_id,p.name,l.currency_code,c.fraction_digits,
    l.original_principal_minor_units,l.outstanding_principal_minor_units,l.total_interest_minor_units,
    l.origination_fee_minor_units,l.status,l.first_due_at,l.maturity_at,l.created_at
  from rim_private.bank_loan_contracts l join rim_private.banks b on b.id=l.bank_id
  join rim_private.bank_loan_products p on p.id=l.product_id
  join rim_private.financial_currencies c on c.currency_code=l.currency_code
  where l.borrower_user_id=auth.uid() order by l.created_at desc,l.id;
end;
$$;

create or replace function public.rim_bank_loan_installments(p_contract_id uuid)
returns table(sequence integer,due_at date,principal_due_minor_units bigint,interest_due_minor_units bigint,
  principal_paid_minor_units bigint,interest_paid_minor_units bigint,late_fee_assessed_minor_units bigint,
  late_fee_paid_minor_units bigint,installment_status text)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from rim_private.bank_loan_contracts where id=p_contract_id and borrower_user_id=auth.uid()) then
    raise exception 'loan_contract_not_found' using errcode='P0002';
  end if;
  return query select i.sequence,i.due_at,i.principal_due_minor_units,i.interest_due_minor_units,
    i.principal_paid_minor_units,i.interest_paid_minor_units,i.late_fee_assessed_minor_units,
    i.late_fee_paid_minor_units,i.status
  from rim_private.bank_loan_installments i where i.contract_id=p_contract_id order by i.sequence;
end;
$$;

create or replace function public.rim_bank_repay_loan(
  p_contract_id uuid,p_amount_minor_units bigint,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid(); v_contract rim_private.bank_loan_contracts%rowtype;
  v_installment rim_private.bank_loan_installments%rowtype;
  v_user_account uuid; v_bank_asset_account uuid; v_bank_income_account uuid; v_tx uuid;
  v_existing rim_private.financial_transactions%rowtype; v_hash text; v_balance numeric; v_reserved numeric;
  v_fee bigint; v_fee_due bigint; v_interest_due bigint; v_principal_due bigint;
  v_fee_paid bigint; v_interest_paid bigint; v_principal_paid bigint; v_remaining bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_contract_id is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_loan_repayment' using errcode='22023';
  end if;
  select * into v_contract from rim_private.bank_loan_contracts
    where id=p_contract_id and borrower_user_id=v_actor for update;
  if not found then raise exception 'active_loan_not_found' using errcode='P0002'; end if;
  v_hash:=md5(concat_ws('|','bank-loan-repayment',p_contract_id::text,p_amount_minor_units::text));
  select * into v_existing from rim_private.financial_transactions
    where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('transaction_id',v_existing.id,'status',v_existing.status,'replayed',true);
  end if;
  if v_contract.status<>'active' then raise exception 'active_loan_not_found' using errcode='P0002'; end if;
  select * into v_installment from rim_private.bank_loan_installments
    where contract_id=p_contract_id and status<>'paid' order by sequence limit 1 for update;
  if not found then raise exception 'loan_has_no_due_installments' using errcode='55000'; end if;
  v_fee:=v_installment.late_fee_assessed_minor_units;
  if v_installment.due_at<current_date and v_fee=0 and v_contract.late_fee_basis_points>0 then
    v_fee:=least(v_contract.maximum_late_fee_minor_units,
      rim_private.bank_round_half_even(
        (v_installment.principal_due_minor_units-v_installment.principal_paid_minor_units+
         v_installment.interest_due_minor_units-v_installment.interest_paid_minor_units)::numeric*
        v_contract.late_fee_basis_points/10000
      ));
  end if;
  v_fee_due:=greatest(0,v_fee-v_installment.late_fee_paid_minor_units);
  v_interest_due:=v_installment.interest_due_minor_units-v_installment.interest_paid_minor_units;
  v_principal_due:=v_installment.principal_due_minor_units-v_installment.principal_paid_minor_units;
  if p_amount_minor_units>v_fee_due+v_interest_due+v_principal_due then
    raise exception 'repayment_exceeds_next_installment' using errcode='22023';
  end if;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,v_contract.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'asset')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_user_account from rim_private.financial_accounts where owner_type='user' and owner_id=v_actor and currency_code=v_contract.currency_code and account_type='liability';
  select id into v_bank_asset_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='asset';
  select id into v_bank_income_account from rim_private.financial_accounts where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='income';
  perform id from rim_private.financial_accounts where id in (v_user_account,v_bank_asset_account,v_bank_income_account) order by id for update;
  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_user_account;
  select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
    where account_id=v_user_account and status='active' and expires_at>now();
  if v_balance-v_reserved<p_amount_minor_units then raise exception 'insufficient_available_balance' using errcode='23514'; end if;
  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'adjustment','Bank loan installment repayment')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then raise exception 'idempotency_key_payload_mismatch' using errcode='22023'; end if;
    return jsonb_build_object('transaction_id',v_existing.id,'status',v_existing.status,'replayed',true);
  end if;
  v_remaining:=p_amount_minor_units;
  v_fee_paid:=least(v_remaining,v_fee_due); v_remaining:=v_remaining-v_fee_paid;
  v_interest_paid:=least(v_remaining,v_interest_due); v_remaining:=v_remaining-v_interest_paid;
  v_principal_paid:=least(v_remaining,v_principal_due); v_remaining:=v_remaining-v_principal_paid;
  if v_remaining<>0 then raise exception 'repayment_allocation_failed' using errcode='23514'; end if;
  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_user_account,v_contract.currency_code,'debit',p_amount_minor_units);
  if v_principal_paid>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_bank_asset_account,v_contract.currency_code,'credit',v_principal_paid);
  end if;
  if v_interest_paid+v_fee_paid>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_bank_income_account,v_contract.currency_code,'credit',v_interest_paid+v_fee_paid);
  end if;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;
  update rim_private.bank_loan_installments set
    late_fee_assessed_minor_units=v_fee,
    late_fee_paid_minor_units=late_fee_paid_minor_units+v_fee_paid,
    interest_paid_minor_units=interest_paid_minor_units+v_interest_paid,
    principal_paid_minor_units=principal_paid_minor_units+v_principal_paid,
    status=case when late_fee_paid_minor_units+v_fee_paid>=v_fee
      and interest_paid_minor_units+v_interest_paid>=interest_due_minor_units
      and principal_paid_minor_units+v_principal_paid>=principal_due_minor_units then 'paid' else 'partial' end,
    updated_at=now()
    where id=v_installment.id;
  update rim_private.bank_loan_contracts set outstanding_principal_minor_units=outstanding_principal_minor_units-v_principal_paid,
    status=case when outstanding_principal_minor_units-v_principal_paid=0 then 'paid' else 'active' end,updated_at=now()
    where id=p_contract_id;
  if v_principal_paid>0 then
    update rim_private.financial_currencies set total_supply_minor_units=greatest(0,total_supply_minor_units-v_principal_paid),updated_at=now()
      where currency_code=v_contract.currency_code;
  end if;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_contract.bank_id,v_actor,'loan.repayment_posted','loan_contract',p_contract_id,
      jsonb_build_object('transaction_id',v_tx,'principal_paid_minor_units',v_principal_paid,
        'interest_paid_minor_units',v_interest_paid,'late_fee_paid_minor_units',v_fee_paid));
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,
    'principal_paid_minor_units',v_principal_paid,'interest_paid_minor_units',v_interest_paid,
    'late_fee_paid_minor_units',v_fee_paid);
end;
$$;


create or replace function public.rim_bank_loan_payoff_quote(p_contract_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid();
  v_contract rim_private.bank_loan_contracts%rowtype;
  v_interest bigint;
  v_late_fee bigint;
  v_future_interest_waived bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_contract_id is null then raise exception 'loan_contract_required' using errcode='22023'; end if;
  select * into v_contract from rim_private.bank_loan_contracts
    where id=p_contract_id and borrower_user_id=v_actor;
  if not found then raise exception 'active_loan_not_found' using errcode='P0002'; end if;
  if not v_contract.early_repayment_allowed then
    return jsonb_build_object('contract_id',p_contract_id,'status',v_contract.status,
      'early_repayment_allowed',false,'outstanding_principal_minor_units',v_contract.outstanding_principal_minor_units::text,
      'interest_due_minor_units','0','late_fee_due_minor_units','0','payoff_total_minor_units','0',
      'future_interest_waived_minor_units','0');
  end if;
  if v_contract.status<>'active' then
    return jsonb_build_object('contract_id',p_contract_id,'status',v_contract.status,
      'outstanding_principal_minor_units',v_contract.outstanding_principal_minor_units::text,
      'interest_due_minor_units','0','late_fee_due_minor_units','0','payoff_total_minor_units','0',
      'future_interest_waived_minor_units','0');
  end if;
  select
    coalesce(sum(case when due_at<=current_date
      then interest_due_minor_units-interest_paid_minor_units else 0 end),0),
    coalesce(sum(case when due_at<current_date then greatest(0,
      (case when late_fee_assessed_minor_units=0 and v_contract.late_fee_basis_points>0
        then least(v_contract.maximum_late_fee_minor_units,
          rim_private.bank_round_half_even(
            (principal_due_minor_units-principal_paid_minor_units+
             interest_due_minor_units-interest_paid_minor_units)::numeric*
            v_contract.late_fee_basis_points/10000))
        else late_fee_assessed_minor_units end)-late_fee_paid_minor_units) else 0 end),0),
    coalesce(sum(interest_due_minor_units-interest_paid_minor_units)
      filter(where due_at>current_date),0)
    into v_interest,v_late_fee,v_future_interest_waived
    from rim_private.bank_loan_installments where contract_id=p_contract_id;
  return jsonb_build_object('contract_id',p_contract_id,'status','active','early_repayment_allowed',true,
    'outstanding_principal_minor_units',v_contract.outstanding_principal_minor_units,
    'interest_due_minor_units',v_interest::text,'late_fee_due_minor_units',v_late_fee::text,
    'payoff_total_minor_units',(v_contract.outstanding_principal_minor_units+v_interest+v_late_fee)::text,
    'future_interest_waived_minor_units',v_future_interest_waived::text);
end;
$$;

create or replace function public.rim_bank_payoff_loan(
  p_contract_id uuid,p_idempotency_key text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid:=auth.uid();
  v_contract rim_private.bank_loan_contracts%rowtype;
  v_existing rim_private.financial_transactions%rowtype;
  v_user_account uuid; v_bank_asset_account uuid; v_bank_income_account uuid;
  v_tx uuid; v_hash text; v_balance numeric; v_reserved numeric;
  v_interest bigint; v_late_fee bigint; v_future_interest_waived bigint;
  v_total bigint; v_fee bigint;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_contract_id is null or p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}
revoke all on function rim_private.bank_build_loan_schedule(bigint,integer,integer,text,date) from public,anon,authenticated;
revoke all on function public.rim_bank_open_deposit(uuid,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_deposits() from public,anon,authenticated;
revoke all on function public.rim_bank_close_deposit(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_bank_apply_for_loan(uuid,bigint,date,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_loan_applications() from public,anon,authenticated;
revoke all on function public.rim_bank_list_loan_applications(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_review_loan_application(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_loans() from public,anon,authenticated;
revoke all on function public.rim_bank_loan_installments(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_repay_loan(uuid,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_bank_loan_payoff_quote(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_payoff_loan(uuid,text) from public,anon,authenticated;

grant execute on function public.rim_bank_open_deposit(uuid,bigint,text) to authenticated;
grant execute on function public.rim_bank_my_deposits() to authenticated;
grant execute on function public.rim_bank_close_deposit(uuid,text) to authenticated;
grant execute on function public.rim_bank_apply_for_loan(uuid,bigint,date,text) to authenticated;
grant execute on function public.rim_bank_my_loan_applications() to authenticated;
grant execute on function public.rim_bank_list_loan_applications(uuid) to authenticated;
grant execute on function public.rim_bank_review_loan_application(uuid,text,text,text) to authenticated;
grant execute on function public.rim_bank_my_loans() to authenticated;
grant execute on function public.rim_bank_loan_installments(uuid) to authenticated;
grant execute on function public.rim_bank_repay_loan(uuid,bigint,text) to authenticated;
grant execute on function public.rim_bank_loan_payoff_quote(uuid) to authenticated;
grant execute on function public.rim_bank_payoff_loan(uuid,text) to authenticated;

commit;
 then
    raise exception 'invalid_loan_payoff' using errcode='22023';
  end if;
  select * into v_contract from rim_private.bank_loan_contracts
    where id=p_contract_id and borrower_user_id=v_actor for update;
  if not found then raise exception 'active_loan_not_found' using errcode='P0002'; end if;
  v_hash:=md5(concat_ws('|','bank-loan-payoff',p_contract_id::text));
  select * into v_existing from rim_private.financial_transactions
    where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('transaction_id',v_existing.id,'status',v_existing.status,'replayed',true);
  end if;
  if v_contract.status<>'active' then raise exception 'active_loan_not_found' using errcode='P0002'; end if;
  if not v_contract.early_repayment_allowed then
    raise exception 'early_loan_repayment_not_allowed' using errcode='55000';
  end if;

  perform id from rim_private.bank_loan_installments
    where contract_id=p_contract_id order by sequence for update;
  select
    coalesce(sum(case when due_at<=current_date
      then interest_due_minor_units-interest_paid_minor_units else 0 end),0),
    coalesce(sum(case when due_at<current_date then greatest(0,
      (case when late_fee_assessed_minor_units=0 and v_contract.late_fee_basis_points>0
        then least(v_contract.maximum_late_fee_minor_units,
          rim_private.bank_round_half_even(
            (principal_due_minor_units-principal_paid_minor_units+
             interest_due_minor_units-interest_paid_minor_units)::numeric*
            v_contract.late_fee_basis_points/10000))
        else late_fee_assessed_minor_units end)-late_fee_paid_minor_units) else 0 end),0),
    coalesce(sum(interest_due_minor_units-interest_paid_minor_units)
      filter(where due_at>current_date),0)
    into v_interest,v_late_fee,v_future_interest_waived
    from rim_private.bank_loan_installments where contract_id=p_contract_id;
  v_total:=v_contract.outstanding_principal_minor_units+v_interest+v_late_fee;
  if v_total<=0 then raise exception 'loan_payoff_amount_invalid' using errcode='23514'; end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('user',v_actor,v_contract.currency_code,'liability')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'asset')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_user_account from rim_private.financial_accounts
    where owner_type='user' and owner_id=v_actor and currency_code=v_contract.currency_code and account_type='liability';
  select id into v_bank_asset_account from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='asset';
  select id into v_bank_income_account from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_contract.bank_id and currency_code=v_contract.currency_code and account_type='income';
  perform id from rim_private.financial_accounts
    where id in (v_user_account,v_bank_asset_account,v_bank_income_account) order by id for update;
  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_user_account;
  select coalesce(sum(amount_minor_units),0) into v_reserved from rim_private.financial_holds
    where account_id=v_user_account and status='active' and expires_at>now();
  if v_balance-v_reserved<v_total then
    raise exception 'insufficient_available_balance' using errcode='23514';
  end if;

  insert into rim_private.financial_transactions(actor_user_id,idempotency_key,request_hash,transaction_type,description)
    values(v_actor,p_idempotency_key,v_hash,'adjustment','Bank loan early payoff')
    on conflict(actor_user_id,idempotency_key) do nothing returning id into v_tx;
  if v_tx is null then
    select * into v_existing from rim_private.financial_transactions
      where actor_user_id=v_actor and idempotency_key=p_idempotency_key;
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('transaction_id',v_existing.id,'status',v_existing.status,'replayed',true);
  end if;

  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_user_account,v_contract.currency_code,'debit',v_total);
  if v_contract.outstanding_principal_minor_units>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_bank_asset_account,v_contract.currency_code,'credit',v_contract.outstanding_principal_minor_units);
  end if;
  if v_interest+v_late_fee>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
      values(v_tx,v_bank_income_account,v_contract.currency_code,'credit',v_interest+v_late_fee);
  end if;
  update rim_private.financial_transactions set status='posted',posted_at=now() where id=v_tx;

  update rim_private.bank_loan_installments set
    late_fee_assessed_minor_units=case when due_at<current_date and late_fee_assessed_minor_units=0
      then least(v_contract.maximum_late_fee_minor_units,
        rim_private.bank_round_half_even(
          (principal_due_minor_units-principal_paid_minor_units+
           interest_due_minor_units-interest_paid_minor_units)::numeric*
          v_contract.late_fee_basis_points/10000))
      else late_fee_assessed_minor_units end,
    late_fee_paid_minor_units=case when due_at<current_date then
      case when late_fee_assessed_minor_units=0 and v_contract.late_fee_basis_points>0
        then least(v_contract.maximum_late_fee_minor_units,
          rim_private.bank_round_half_even(
            (principal_due_minor_units-principal_paid_minor_units+
             interest_due_minor_units-interest_paid_minor_units)::numeric*
            v_contract.late_fee_basis_points/10000))
        else late_fee_assessed_minor_units end
      else late_fee_paid_minor_units end,
    interest_paid_minor_units=case when due_at<=current_date
      then interest_due_minor_units else interest_paid_minor_units end,
    principal_paid_minor_units=principal_due_minor_units,
    status='paid',updated_at=now()
    where contract_id=p_contract_id;
  update rim_private.bank_loan_contracts set outstanding_principal_minor_units=0,
    status='paid',updated_at=now() where id=p_contract_id;
  if v_contract.outstanding_principal_minor_units>0 then
    update rim_private.financial_currencies
      set total_supply_minor_units=greatest(0,total_supply_minor_units-v_contract.outstanding_principal_minor_units),
          updated_at=now()
      where currency_code=v_contract.currency_code;
  end if;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_contract.bank_id,v_actor,'loan.early_payoff_posted','loan_contract',p_contract_id,
      jsonb_build_object('transaction_id',v_tx,'principal_paid_minor_units',v_contract.outstanding_principal_minor_units::text,
        'interest_paid_minor_units',v_interest::text,'late_fee_paid_minor_units',v_late_fee::text,
        'future_interest_waived_minor_units',v_future_interest_waived));
  return jsonb_build_object('transaction_id',v_tx,'status','paid','replayed',false,
    'principal_paid_minor_units',v_contract.outstanding_principal_minor_units,
    'interest_paid_minor_units',v_interest,'late_fee_paid_minor_units',v_late_fee,
    'future_interest_waived_minor_units',v_future_interest_waived,
    'payoff_total_minor_units',v_total::text);
end;
$$;

revoke all on function rim_private.bank_round_half_even(numeric) from public,anon,authenticated;
revoke all on function rim_private.bank_build_loan_schedule(bigint,integer,integer,text,date) from public,anon,authenticated;
revoke all on function public.rim_bank_open_deposit(uuid,bigint,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_deposits() from public,anon,authenticated;
revoke all on function public.rim_bank_close_deposit(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_bank_apply_for_loan(uuid,bigint,date,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_loan_applications() from public,anon,authenticated;
revoke all on function public.rim_bank_list_loan_applications(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_review_loan_application(uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_loans() from public,anon,authenticated;
revoke all on function public.rim_bank_loan_installments(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_repay_loan(uuid,bigint,text) from public,anon,authenticated;

grant execute on function public.rim_bank_open_deposit(uuid,bigint,text) to authenticated;
grant execute on function public.rim_bank_my_deposits() to authenticated;
grant execute on function public.rim_bank_close_deposit(uuid,text) to authenticated;
grant execute on function public.rim_bank_apply_for_loan(uuid,bigint,date,text) to authenticated;
grant execute on function public.rim_bank_my_loan_applications() to authenticated;
grant execute on function public.rim_bank_list_loan_applications(uuid) to authenticated;
grant execute on function public.rim_bank_review_loan_application(uuid,text,text,text) to authenticated;
grant execute on function public.rim_bank_my_loans() to authenticated;
grant execute on function public.rim_bank_loan_installments(uuid) to authenticated;
grant execute on function public.rim_bank_repay_loan(uuid,bigint,text) to authenticated;

commit;
