-- STAGED ONLY — internal bank credit contracts backed by the RIM double-entry ledger.
-- This is not a production migration. Replay only on disposable PostgreSQL until reviewed.
begin;

alter table rim_private.financial_transactions
  drop constraint if exists financial_transactions_transaction_type_check;
alter table rim_private.financial_transactions
  add constraint financial_transactions_transaction_type_check
  check (transaction_type in (
    'transfer','issuance','adjustment','exchange',
    'bank_deposit_open','bank_deposit_close',
    'bank_loan_disbursement','bank_loan_repayment'
  ));

create table if not exists rim_private.bank_loan_contracts (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  product_id uuid not null references rim_private.bank_loan_products(id) on delete restrict,
  borrower_user_id uuid not null references auth.users(id) on delete restrict,
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  principal_minor_units bigint not null check (principal_minor_units > 0),
  principal_outstanding_minor_units bigint not null check (principal_outstanding_minor_units between 0 and principal_minor_units),
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_months integer not null check (term_months between 1 and 360),
  repayment_method text not null check (repayment_method in ('annuity','equal_principal')),
  origination_fee_basis_points integer not null check (origination_fee_basis_points between 0 and 10000),
  origination_fee_minor_units bigint not null check (origination_fee_minor_units >= 0),
  late_fee_basis_points integer not null check (late_fee_basis_points between 0 and 10000),
  maximum_late_fee_minor_units bigint not null check (maximum_late_fee_minor_units >= 0),
  late_fees_assessed_minor_units bigint not null default 0 check (late_fees_assessed_minor_units >= 0),
  early_repayment_allowed boolean not null,
  first_payment_due_date date not null,
  status text not null default 'active' check (status in ('active','paid_off','cancelled')),
  opened_at timestamptz not null default clock_timestamp(),
  opened_transaction_id uuid not null unique references rim_private.financial_transactions(id) on delete restrict,
  last_payment_transaction_id uuid references rim_private.financial_transactions(id) on delete restrict,
  closed_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  constraint bank_loan_contract_close_state check (
    (status='active' and closed_at is null)
    or (status<>'active' and closed_at is not null)
  ),
  constraint bank_loan_contract_principal_state check (
    (status='paid_off' and principal_outstanding_minor_units=0)
    or (status<>'paid_off' and principal_outstanding_minor_units>0)
  ),
  constraint bank_loan_contract_late_fee_cap check (
    late_fees_assessed_minor_units<=maximum_late_fee_minor_units
  )
);
create index if not exists bank_loan_contract_borrower_history
  on rim_private.bank_loan_contracts(borrower_user_id,created_at desc,id desc);
create index if not exists bank_loan_contract_bank_status
  on rim_private.bank_loan_contracts(bank_id,status,created_at desc);

create table if not exists rim_private.bank_loan_installments (
  id uuid primary key default gen_random_uuid(),
  contract_id uuid not null references rim_private.bank_loan_contracts(id) on delete restrict,
  installment_number integer not null check (installment_number between 1 and 360),
  due_date date not null,
  principal_due_minor_units bigint not null check (principal_due_minor_units >= 0),
  interest_due_minor_units bigint not null check (interest_due_minor_units >= 0),
  principal_paid_minor_units bigint not null default 0 check (principal_paid_minor_units between 0 and principal_due_minor_units),
  interest_paid_minor_units bigint not null default 0 check (interest_paid_minor_units between 0 and interest_due_minor_units),
  late_fee_minor_units bigint not null default 0 check (late_fee_minor_units >= 0),
  late_fee_paid_minor_units bigint not null default 0 check (late_fee_paid_minor_units between 0 and late_fee_minor_units),
  late_fee_assessed_at timestamptz,
  status text not null default 'due' check (status in ('due','partial','overdue','paid')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  unique(contract_id,installment_number),
  constraint bank_loan_installment_late_fee_state check (
    (late_fee_minor_units=0 and late_fee_assessed_at is null)
    or late_fee_assessed_at is not null
  )
);
create index if not exists bank_loan_installment_due_idx
  on rim_private.bank_loan_installments(contract_id,due_date,installment_number);

alter table rim_private.bank_loan_contracts enable row level security;
alter table rim_private.bank_loan_installments enable row level security;
revoke all on rim_private.bank_loan_contracts,rim_private.bank_loan_installments from public,anon,authenticated;
grant select,insert,update,delete on rim_private.bank_loan_contracts,rim_private.bank_loan_installments to service_role;

create or replace function rim_private.guard_bank_loan_contract_mutation()
returns trigger
language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $function$
begin
  if tg_op='DELETE' then
    raise exception 'bank_loan_contracts_are_not_deletable' using errcode='55000';
  end if;
  if row(
    new.bank_id,new.product_id,new.borrower_user_id,new.currency_code,
    new.principal_minor_units,new.annual_rate_basis_points,new.term_months,
    new.repayment_method,new.origination_fee_basis_points,new.origination_fee_minor_units,
    new.late_fee_basis_points,new.maximum_late_fee_minor_units,
    new.early_repayment_allowed,new.first_payment_due_date,new.opened_at,new.opened_transaction_id
  ) is distinct from row(
    old.bank_id,old.product_id,old.borrower_user_id,old.currency_code,
    old.principal_minor_units,old.annual_rate_basis_points,old.term_months,
    old.repayment_method,old.origination_fee_basis_points,old.origination_fee_minor_units,
    old.late_fee_basis_points,old.maximum_late_fee_minor_units,
    old.early_repayment_allowed,old.first_payment_due_date,old.opened_at,old.opened_transaction_id
  ) then
    raise exception 'bank_loan_contract_terms_are_immutable' using errcode='55000';
  end if;
  if old.status<>'active' then
    raise exception 'closed_bank_loan_contract_is_immutable' using errcode='55000';
  end if;
  if new.principal_outstanding_minor_units>old.principal_outstanding_minor_units
     or new.late_fees_assessed_minor_units<old.late_fees_assessed_minor_units
     or new.late_fees_assessed_minor_units>new.maximum_late_fee_minor_units then
    raise exception 'bank_loan_contract_balance_cannot_increase' using errcode='55000';
  end if;
  return new;
end;
$function$;
revoke all on function rim_private.guard_bank_loan_contract_mutation() from public,anon,authenticated;
drop trigger if exists bank_loan_contracts_immutable_terms on rim_private.bank_loan_contracts;
create trigger bank_loan_contracts_immutable_terms
before update or delete on rim_private.bank_loan_contracts
for each row execute function rim_private.guard_bank_loan_contract_mutation();

create or replace function rim_private.guard_bank_loan_installment_mutation()
returns trigger
language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $function$
begin
  if tg_op='DELETE' then
    raise exception 'bank_loan_installments_are_not_deletable' using errcode='55000';
  end if;
  if row(new.contract_id,new.installment_number,new.due_date,
         new.principal_due_minor_units,new.interest_due_minor_units)
     is distinct from
     row(old.contract_id,old.installment_number,old.due_date,
         old.principal_due_minor_units,old.interest_due_minor_units) then
    raise exception 'bank_loan_schedule_terms_are_immutable' using errcode='55000';
  end if;
  if new.principal_paid_minor_units<old.principal_paid_minor_units
     or new.interest_paid_minor_units<old.interest_paid_minor_units
     or new.late_fee_paid_minor_units<old.late_fee_paid_minor_units then
    raise exception 'bank_loan_installment_payments_cannot_decrease' using errcode='55000';
  end if;
  if old.late_fee_assessed_at is not null and
     row(new.late_fee_minor_units,new.late_fee_assessed_at)
     is distinct from row(old.late_fee_minor_units,old.late_fee_assessed_at) then
    raise exception 'bank_loan_late_fee_assessment_is_immutable' using errcode='55000';
  end if;
  if old.late_fee_assessed_at is null and new.late_fee_assessed_at is null
     and new.late_fee_minor_units<>old.late_fee_minor_units then
    raise exception 'bank_loan_late_fee_requires_assessment_timestamp' using errcode='55000';
  end if;
  if new.status='paid' and (
    new.principal_paid_minor_units<>new.principal_due_minor_units
    or new.interest_paid_minor_units<>new.interest_due_minor_units
    or new.late_fee_paid_minor_units<>new.late_fee_minor_units
  ) then
    raise exception 'bank_loan_installment_paid_state_mismatch' using errcode='23514';
  end if;
  return new;
end;
$function$;
revoke all on function rim_private.guard_bank_loan_installment_mutation() from public,anon,authenticated;
drop trigger if exists bank_loan_installments_immutable_terms on rim_private.bank_loan_installments;
create trigger bank_loan_installments_immutable_terms
before update or delete on rim_private.bank_loan_installments
for each row execute function rim_private.guard_bank_loan_installment_mutation();

create or replace function rim_private.guard_rub_bank_loan_product()
returns trigger
language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $function$
begin
  if new.currency_code in ('RUB','RUB-RIM') then
    raise exception 'rub_bank_loan_requires_external_settlement' using errcode='23514';
  end if;
  if new.early_repayment_allowed then
    raise exception 'early_repayment_not_available_in_v1' using errcode='23514';
  end if;
  if new.origination_fee_basis_points>=10000 then
    raise exception 'bank_loan_origination_fee_must_be_less_than_principal' using errcode='23514';
  end if;
  return new;
end;
$function$;
revoke all on function rim_private.guard_rub_bank_loan_product() from public,anon,authenticated;
drop trigger if exists bank_loan_products_reject_rub on rim_private.bank_loan_products;
create trigger bank_loan_products_reject_rub
before insert or update of currency_code,early_repayment_allowed on rim_private.bank_loan_products
for each row execute function rim_private.guard_rub_bank_loan_product();

create or replace function public.rim_bank_open_loan(
  p_product_id uuid,
  p_principal_minor_units bigint,
  p_first_payment_due_date date,
  p_idempotency_key text
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $function$
declare
  v_actor uuid:=auth.uid();
  v_product rim_private.bank_loan_products%rowtype;
  v_bank rim_private.banks%rowtype;
  v_wallet uuid;
  v_bank_asset uuid;
  v_bank_income uuid;
  v_tx uuid;
  v_contract uuid;
  v_existing rim_private.financial_transactions%rowtype;
  v_key text;
  v_hash text;
  v_fee bigint;
  v_net bigint;
  v_rate numeric;
  v_payment bigint;
  v_outstanding bigint;
  v_interest bigint;
  v_principal_due bigint;
  v_period_total bigint;
  v_due_date date;
  v_opened_at timestamptz:=clock_timestamp();
  v_i integer;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_id is null or p_principal_minor_units is null or p_principal_minor_units<=0
     or p_first_payment_due_date is null or p_first_payment_due_date<current_date
     or p_first_payment_due_date>(current_date+interval '1 month')::date
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_bank_loan_request' using errcode='22023';
  end if;

  v_key:='bank-loan-open:'||p_idempotency_key;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||v_key,0));
  v_hash:=md5(concat_ws('|','bank_loan_open',p_product_id::text,p_principal_minor_units::text,p_first_payment_due_date::text));

  select * into v_existing from rim_private.financial_transactions
  where actor_user_id=v_actor and idempotency_key=v_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    select id into v_contract from rim_private.bank_loan_contracts
    where opened_transaction_id=v_existing.id;
    if v_contract is null then raise exception 'bank_loan_replay_incomplete' using errcode='55000'; end if;
    return v_contract;
  end if;

  select * into v_product from rim_private.bank_loan_products
  where id=p_product_id and status='active' for share;
  if not found then raise exception 'bank_loan_product_unavailable' using errcode='P0002'; end if;
  select * into v_bank from rim_private.banks where id=v_product.bank_id for share;
  if not found or v_bank.status<>'active' then
    raise exception 'bank_not_accepting_loans' using errcode='55000';
  end if;
  if p_principal_minor_units<v_product.minimum_principal_minor_units
     or p_principal_minor_units>v_product.maximum_principal_minor_units then
    raise exception 'bank_loan_amount_out_of_range' using errcode='22023';
  end if;
  if v_product.currency_code in ('RUB','RUB-RIM') then
    raise exception 'rub_bank_loan_requires_external_settlement' using errcode='55000';
  end if;
  if v_product.early_repayment_allowed then
    raise exception 'early_repayment_not_available_in_v1' using errcode='55000';
  end if;
  if not exists(select 1 from rim_private.financial_currencies
    where currency_code=v_product.currency_code and status='active') then
    raise exception 'bank_loan_currency_unavailable' using errcode='55000';
  end if;

  v_fee:=rim_private.round_half_even(
    p_principal_minor_units::numeric*v_product.origination_fee_basis_points/10000
  );
  v_net:=p_principal_minor_units-v_fee;
  if v_net<=0 then raise exception 'bank_loan_fee_exceeds_disbursement' using errcode='22023'; end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('user',v_actor,v_product.currency_code,'liability')
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_wallet from rim_private.financial_accounts
  where owner_type='user' and owner_id=v_actor and currency_code=v_product.currency_code
    and account_type='liability' for update;
  if v_wallet is null or not exists(select 1 from rim_private.financial_accounts where id=v_wallet and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('bank',v_product.bank_id,v_product.currency_code,'asset')
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_bank_asset from rim_private.financial_accounts
  where owner_type='bank' and owner_id=v_product.bank_id
    and currency_code=v_product.currency_code and account_type='asset' for update;
  if v_bank_asset is null or not exists(select 1 from rim_private.financial_accounts where id=v_bank_asset and status='active') then
    raise exception 'bank_loan_asset_account_not_active' using errcode='55000';
  end if;

  if v_fee>0 then
    insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_product.bank_id,v_product.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
    select id into v_bank_income from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_product.bank_id
      and currency_code=v_product.currency_code and account_type='income' for update;
    if v_bank_income is null or not exists(select 1 from rim_private.financial_accounts where id=v_bank_income and status='active') then
      raise exception 'bank_loan_income_account_not_active' using errcode='55000';
    end if;
  end if;

  insert into rim_private.financial_transactions(
    actor_user_id,idempotency_key,request_hash,transaction_type,description
  ) values(v_actor,v_key,v_hash,'bank_loan_disbursement','Bank loan disbursed')
  returning id into v_tx;

  if v_fee>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values
      (v_tx,v_bank_asset,v_product.currency_code,'debit',p_principal_minor_units),
      (v_tx,v_wallet,v_product.currency_code,'credit',v_net),
      (v_tx,v_bank_income,v_product.currency_code,'credit',v_fee);
  else
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values
      (v_tx,v_bank_asset,v_product.currency_code,'debit',p_principal_minor_units),
      (v_tx,v_wallet,v_product.currency_code,'credit',p_principal_minor_units);
  end if;

  insert into rim_private.bank_loan_contracts(
    bank_id,product_id,borrower_user_id,currency_code,principal_minor_units,
    principal_outstanding_minor_units,annual_rate_basis_points,term_months,
    repayment_method,origination_fee_basis_points,origination_fee_minor_units,
    late_fee_basis_points,maximum_late_fee_minor_units,early_repayment_allowed,
    first_payment_due_date,opened_at,opened_transaction_id
  ) values (
    v_product.bank_id,v_product.id,v_actor,v_product.currency_code,p_principal_minor_units,
    p_principal_minor_units,v_product.annual_rate_basis_points,v_product.term_months,
    v_product.repayment_method,v_product.origination_fee_basis_points,v_fee,
    v_product.late_fee_basis_points,v_product.maximum_late_fee_minor_units,
    v_product.early_repayment_allowed,p_first_payment_due_date,v_opened_at,v_tx
  ) returning id into v_contract;

  v_rate:=v_product.annual_rate_basis_points::numeric/120000;
  if v_product.repayment_method='annuity' then
    if v_rate=0 then
      v_payment:=rim_private.round_half_even(p_principal_minor_units::numeric/v_product.term_months);
    else
      v_payment:=rim_private.round_half_even(
        p_principal_minor_units::numeric*v_rate/(1-power(1+v_rate,-v_product.term_months))
      );
    end if;
  else
    v_payment:=ceil(p_principal_minor_units::numeric/v_product.term_months)::bigint;
  end if;

  v_outstanding:=p_principal_minor_units;
  for v_i in 1..v_product.term_months loop
    v_interest:=rim_private.round_half_even(v_outstanding::numeric*v_rate);
    if v_i=v_product.term_months then
      v_principal_due:=v_outstanding;
    elsif v_product.repayment_method='annuity' then
      v_principal_due:=least(v_outstanding,greatest(0,v_payment-v_interest));
    else
      v_principal_due:=least(v_outstanding,v_payment);
    end if;
    v_period_total:=v_principal_due+v_interest;
    if v_principal_due<=0 and v_i<v_product.term_months then
      raise exception 'bank_loan_amortization_not_convergent' using errcode='22023';
    end if;
    v_due_date:=(p_first_payment_due_date+make_interval(months=>v_i-1))::date;
    insert into rim_private.bank_loan_installments(
      contract_id,installment_number,due_date,principal_due_minor_units,interest_due_minor_units
    ) values(v_contract,v_i,v_due_date,v_principal_due,v_interest);
    v_outstanding:=v_outstanding-v_principal_due;
  end loop;

  update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=v_tx;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
  values(v_product.bank_id,v_actor,'loan.opened','loan_contract',v_contract,
    jsonb_build_object('currency_code',v_product.currency_code,'principal_minor_units',p_principal_minor_units,
      'net_disbursed_minor_units',v_net,'origination_fee_minor_units',v_fee,'transaction_id',v_tx));
  return v_contract;
end;
$function$;

create or replace function public.rim_bank_my_loans(p_limit integer default 50)
returns table(
  contract_id uuid,bank_id uuid,bank_name text,product_id uuid,product_name text,
  currency_code text,currency_symbol text,fraction_digits smallint,
  principal_minor_units bigint,principal_outstanding_minor_units bigint,
  annual_rate_basis_points integer,term_months integer,repayment_method text,
  opened_at timestamptz,contract_status text
)
language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $function$
  select l.id,l.bank_id,b.name,l.product_id,p.name,l.currency_code,c.symbol,c.fraction_digits,
    l.principal_minor_units,l.principal_outstanding_minor_units,l.annual_rate_basis_points,
    l.term_months,l.repayment_method,l.opened_at,l.status
  from rim_private.bank_loan_contracts l
  join rim_private.banks b on b.id=l.bank_id
  join rim_private.bank_loan_products p on p.id=l.product_id
  join rim_private.financial_currencies c on c.currency_code=l.currency_code
  where l.borrower_user_id=auth.uid()
  order by l.created_at desc,l.id desc
  limit least(greatest(coalesce(p_limit,50),1),100)
$function$;

create or replace function public.rim_bank_loan_schedule(p_contract_id uuid)
returns table(
  installment_id uuid,installment_number integer,due_date date,
  principal_due_minor_units bigint,interest_due_minor_units bigint,
  principal_paid_minor_units bigint,interest_paid_minor_units bigint,
  late_fee_minor_units bigint,late_fee_paid_minor_units bigint,installment_status text
)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $function$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from rim_private.bank_loan_contracts
    where id=p_contract_id and borrower_user_id=auth.uid()) then
    raise exception 'bank_loan_contract_not_found' using errcode='P0002';
  end if;
  return query
    select s.id,s.installment_number,s.due_date,s.principal_due_minor_units,s.interest_due_minor_units,
      s.principal_paid_minor_units,s.interest_paid_minor_units,s.late_fee_minor_units,
      s.late_fee_paid_minor_units,
      case
        when s.status='paid' then 'paid'
        when s.due_date<current_date then 'overdue'
        when s.principal_paid_minor_units>0 or s.interest_paid_minor_units>0 or s.late_fee_paid_minor_units>0 then 'partial'
        else 'due'
      end
    from rim_private.bank_loan_installments s
    where s.contract_id=p_contract_id
    order by s.installment_number;
end;
$function$;

create or replace function public.rim_bank_repay_loan(
  p_contract_id uuid,
  p_amount_minor_units bigint,
  p_idempotency_key text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $function$
declare
  v_actor uuid:=auth.uid();
  v_contract rim_private.bank_loan_contracts%rowtype;
  v_installment rim_private.bank_loan_installments%rowtype;
  v_wallet uuid;
  v_bank_asset uuid;
  v_bank_interest_income uuid;
  v_bank_late_income uuid;
  v_tx uuid;
  v_existing rim_private.financial_transactions%rowtype;
  v_key text;
  v_hash text;
  v_balance numeric;
  v_reserved numeric;
  v_cap_remaining bigint;
  v_fee bigint;
  v_fee_base bigint;
  v_payment_remaining bigint;
  v_fee_paid bigint:=0;
  v_interest_paid bigint:=0;
  v_principal_paid bigint:=0;
  v_take bigint;
  v_total_due bigint:=0;
  v_assessed bigint:=0;
  v_alloc_fee bigint;
  v_alloc_interest bigint;
  v_alloc_principal bigint;
  v_status text;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_contract_id is null or p_amount_minor_units is null or p_amount_minor_units<=0
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,160}$' then
    raise exception 'invalid_bank_loan_payment' using errcode='22023';
  end if;
  v_key:='bank-loan-payment:'||p_idempotency_key;
  perform pg_advisory_xact_lock(hashtextextended(v_actor::text||':'||v_key,0));
  v_hash:=md5(concat_ws('|','bank_loan_repayment',p_contract_id::text,p_amount_minor_units::text));

  select * into v_existing from rim_private.financial_transactions
  where actor_user_id=v_actor and idempotency_key=v_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('transaction_id',v_existing.id,'status',v_existing.status,'replayed',true);
  end if;

  select * into v_contract from rim_private.bank_loan_contracts
  where id=p_contract_id and borrower_user_id=v_actor for update;
  if not found then raise exception 'bank_loan_contract_not_found' using errcode='P0002'; end if;
  if v_contract.status<>'active' then raise exception 'bank_loan_not_active' using errcode='55000'; end if;

  select id into v_wallet from rim_private.financial_accounts
  where owner_type='user' and owner_id=v_actor and currency_code=v_contract.currency_code
    and account_type='liability' for update;
  if v_wallet is null or not exists(select 1 from rim_private.financial_accounts where id=v_wallet and status='active') then
    raise exception 'financial_account_not_active' using errcode='55000';
  end if;
  select coalesce(sum(case when side='credit' then amount_minor_units else -amount_minor_units end),0)
    into v_balance from rim_private.financial_entries where account_id=v_wallet;
  select coalesce(sum(amount_minor_units),0) into v_reserved
    from rim_private.financial_holds where account_id=v_wallet and status='active' and expires_at>now();
  if v_balance-v_reserved<p_amount_minor_units then
    raise exception 'insufficient_available_balance' using errcode='23514';
  end if;

  v_cap_remaining:=greatest(0,v_contract.maximum_late_fee_minor_units-v_contract.late_fees_assessed_minor_units);
  for v_installment in
    select * from rim_private.bank_loan_installments
    where contract_id=v_contract.id and due_date<current_date
      and status<>'paid' and late_fee_assessed_at is null
    order by installment_number
    for update
  loop
    v_fee_base:=(v_installment.principal_due_minor_units-v_installment.principal_paid_minor_units)
      +(v_installment.interest_due_minor_units-v_installment.interest_paid_minor_units);
    v_fee:=least(v_cap_remaining,rim_private.round_half_even(
      v_fee_base::numeric*v_contract.late_fee_basis_points/10000
    ));
    update rim_private.bank_loan_installments
    set late_fee_minor_units=v_fee,late_fee_assessed_at=clock_timestamp(),updated_at=clock_timestamp()
    where id=v_installment.id;
    v_assessed:=v_assessed+v_fee;
    v_cap_remaining:=v_cap_remaining-v_fee;
  end loop;
  if v_assessed>0 then
    update rim_private.bank_loan_contracts
    set late_fees_assessed_minor_units=late_fees_assessed_minor_units+v_assessed
    where id=v_contract.id;
  end if;

  select coalesce(sum(
    (principal_due_minor_units-principal_paid_minor_units)
    +(interest_due_minor_units-interest_paid_minor_units)
    +(late_fee_minor_units-late_fee_paid_minor_units)
  ),0)::bigint into v_total_due
  from rim_private.bank_loan_installments
  where contract_id=v_contract.id and due_date<=current_date and status<>'paid';
  if p_amount_minor_units>v_total_due then
    raise exception 'bank_loan_payment_exceeds_due_amount' using errcode='22023';
  end if;
  if v_total_due=0 then raise exception 'bank_loan_no_installment_due' using errcode='55000'; end if;

  insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
  values('bank',v_contract.bank_id,v_contract.currency_code,'asset')
  on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
  select id into v_bank_asset from rim_private.financial_accounts
  where owner_type='bank' and owner_id=v_contract.bank_id
    and currency_code=v_contract.currency_code and account_type='asset' for update;
  if v_bank_asset is null or not exists(select 1 from rim_private.financial_accounts where id=v_bank_asset and status='active') then
    raise exception 'bank_loan_asset_account_not_active' using errcode='55000';
  end if;

  v_payment_remaining:=p_amount_minor_units;
  for v_installment in
    select * from rim_private.bank_loan_installments
    where contract_id=v_contract.id and due_date<=current_date and status<>'paid'
    order by installment_number
    for update
  loop
    v_alloc_fee:=least(v_payment_remaining,
      v_installment.late_fee_minor_units-v_installment.late_fee_paid_minor_units);
    v_payment_remaining:=v_payment_remaining-v_alloc_fee;
    v_fee_paid:=v_fee_paid+v_alloc_fee;

    v_alloc_interest:=least(v_payment_remaining,
      v_installment.interest_due_minor_units-v_installment.interest_paid_minor_units);
    v_payment_remaining:=v_payment_remaining-v_alloc_interest;
    v_interest_paid:=v_interest_paid+v_alloc_interest;

    v_alloc_principal:=least(v_payment_remaining,
      v_installment.principal_due_minor_units-v_installment.principal_paid_minor_units);
    v_payment_remaining:=v_payment_remaining-v_alloc_principal;
    v_principal_paid:=v_principal_paid+v_alloc_principal;

    v_status:=case
      when v_installment.principal_paid_minor_units+v_alloc_principal=v_installment.principal_due_minor_units
       and v_installment.interest_paid_minor_units+v_alloc_interest=v_installment.interest_due_minor_units
       and v_installment.late_fee_paid_minor_units+v_alloc_fee=v_installment.late_fee_minor_units then 'paid'
      when v_installment.due_date<current_date then 'overdue'
      else 'partial'
    end;
    update rim_private.bank_loan_installments
    set late_fee_paid_minor_units=late_fee_paid_minor_units+v_alloc_fee,
        interest_paid_minor_units=interest_paid_minor_units+v_alloc_interest,
        principal_paid_minor_units=principal_paid_minor_units+v_alloc_principal,
        status=v_status,updated_at=clock_timestamp()
    where id=v_installment.id;
    exit when v_payment_remaining=0;
  end loop;
  if v_payment_remaining<>0 then raise exception 'bank_loan_payment_allocation_mismatch' using errcode='55000'; end if;

  if v_interest_paid>0 then
    insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
    select id into v_bank_interest_income from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_contract.bank_id
      and currency_code=v_contract.currency_code and account_type='income' for update;
    if v_bank_interest_income is null or not exists(select 1 from rim_private.financial_accounts where id=v_bank_interest_income and status='active') then
      raise exception 'bank_loan_income_account_not_active' using errcode='55000';
    end if;
  end if;
  if v_fee_paid>0 then
    insert into rim_private.financial_accounts(owner_type,owner_id,currency_code,account_type)
    values('bank',v_contract.bank_id,v_contract.currency_code,'income')
    on conflict(owner_type,owner_id,currency_code,account_type) do nothing;
    select id into v_bank_late_income from rim_private.financial_accounts
    where owner_type='bank' and owner_id=v_contract.bank_id
      and currency_code=v_contract.currency_code and account_type='income' for update;
    if v_bank_late_income is null or not exists(select 1 from rim_private.financial_accounts where id=v_bank_late_income and status='active') then
      raise exception 'bank_loan_income_account_not_active' using errcode='55000';
    end if;
  end if;

  insert into rim_private.financial_transactions(
    actor_user_id,idempotency_key,request_hash,transaction_type,description
  ) values(v_actor,v_key,v_hash,'bank_loan_repayment','Bank loan repayment')
  returning id into v_tx;

  insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
  values(v_tx,v_wallet,v_contract.currency_code,'debit',p_amount_minor_units);
  if v_principal_paid>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_bank_asset,v_contract.currency_code,'credit',v_principal_paid);
  end if;
  if v_interest_paid>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_bank_interest_income,v_contract.currency_code,'credit',v_interest_paid);
  end if;
  if v_fee_paid>0 then
    insert into rim_private.financial_entries(transaction_id,account_id,currency_code,side,amount_minor_units)
    values(v_tx,v_bank_late_income,v_contract.currency_code,'credit',v_fee_paid);
  end if;

  update rim_private.bank_loan_contracts
  set principal_outstanding_minor_units=greatest(0,principal_outstanding_minor_units-v_principal_paid),
      last_payment_transaction_id=v_tx,
      status=case when principal_outstanding_minor_units-v_principal_paid=0 then 'paid_off' else 'active' end,
      closed_at=case when principal_outstanding_minor_units-v_principal_paid=0 then clock_timestamp() else null end
  where id=v_contract.id;

  update rim_private.financial_transactions set status='posted',posted_at=clock_timestamp() where id=v_tx;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
  values(v_contract.bank_id,v_actor,'loan.repaid','loan_contract',v_contract.id,
    jsonb_build_object('currency_code',v_contract.currency_code,'paid_minor_units',p_amount_minor_units,
      'principal_minor_units',v_principal_paid,'interest_minor_units',v_interest_paid,
      'late_fee_minor_units',v_fee_paid,'transaction_id',v_tx));
  return jsonb_build_object('transaction_id',v_tx,'status','posted','replayed',false,
    'principal_paid_minor_units',v_principal_paid,'interest_paid_minor_units',v_interest_paid,
    'late_fee_paid_minor_units',v_fee_paid,'remaining_principal_minor_units',
    greatest(0,v_contract.principal_outstanding_minor_units-v_principal_paid));
end;
$function$;

revoke all on function public.rim_bank_open_loan(uuid,bigint,date,text) from public,anon,authenticated;
revoke all on function public.rim_bank_my_loans(integer) from public,anon,authenticated;
revoke all on function public.rim_bank_loan_schedule(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_repay_loan(uuid,bigint,text) from public,anon,authenticated;
grant execute on function public.rim_bank_open_loan(uuid,bigint,date,text) to authenticated;
grant execute on function public.rim_bank_my_loans(integer) to authenticated;
grant execute on function public.rim_bank_loan_schedule(uuid) to authenticated;
grant execute on function public.rim_bank_repay_loan(uuid,bigint,text) to authenticated;

comment on table rim_private.bank_loan_contracts is
  'Internal RIM credit contracts. Disbursement and repayment are journaled; this is not external cash lending.';
comment on table rim_private.bank_loan_installments is
  'Immutable-term monthly amortization schedule with partial payments and capped late-fee assessment.';
comment on function public.rim_bank_open_loan(uuid,bigint,date,text) is
  'Opens an internal bank loan with a validated first-payment date, credits the borrower wallet and posts a balanced loan receivable journal.';
comment on function public.rim_bank_repay_loan(uuid,bigint,text) is
  'Collects due installments only, allocating late fees, interest and principal in that order.';

commit;
