-- RIM Banking Directory v1
-- Applied to production PostgreSQL 17 on 2026-12-09 as migration 20261209063034.
-- This release implements bank registration, staff permissions and product catalogues.
-- Deposit contracts, loan origination/repayment and bank settlement are intentionally not enabled.

begin;

create table if not exists rim_private.banks (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
  name text not null check (length(btrim(name)) between 3 and 80),
  short_name text not null check (length(btrim(short_name)) between 2 and 24),
  description text not null default '' check (length(description) <= 1000),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending_review' check (status in ('pending_review','active','paused','resolution','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);
create index if not exists rim_banks_public_catalog_idx on rim_private.banks(status,created_at desc,id);
create index if not exists rim_banks_owner_idx on rim_private.banks(owner_user_id,created_at desc);

create table if not exists rim_private.bank_members (
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('owner','chair','director','credit_manager','cashier','analyst','auditor')),
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(bank_id,user_id)
);
create index if not exists rim_bank_members_user_idx on rim_private.bank_members(user_id,created_at desc);

create table if not exists rim_private.bank_deposit_products (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  name text not null check (length(btrim(name)) between 3 and 80),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  minimum_principal_minor_units bigint not null check (minimum_principal_minor_units > 0),
  maximum_principal_minor_units bigint not null check (maximum_principal_minor_units >= minimum_principal_minor_units),
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_days integer not null check (term_days between 1 and 3650),
  day_count_basis smallint not null default 365 check (day_count_basis in (360,365,366)),
  compounding text not null default 'simple' check (compounding in ('simple','daily')),
  early_withdrawal_allowed boolean not null default false,
  early_withdrawal_penalty_basis_points integer not null default 0 check (early_withdrawal_penalty_basis_points between 0 and 10000),
  status text not null default 'draft' check (status in ('draft','active','paused','retired')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_bank_deposit_products_catalog_idx on rim_private.bank_deposit_products(bank_id,status,created_at desc);

create table if not exists rim_private.bank_loan_products (
  id uuid primary key default gen_random_uuid(),
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  name text not null check (length(btrim(name)) between 3 and 80),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  minimum_principal_minor_units bigint not null check (minimum_principal_minor_units > 0),
  maximum_principal_minor_units bigint not null check (maximum_principal_minor_units >= minimum_principal_minor_units),
  annual_rate_basis_points integer not null check (annual_rate_basis_points between 0 and 100000),
  term_months integer not null check (term_months between 1 and 360),
  repayment_method text not null default 'annuity' check (repayment_method in ('annuity','equal_principal')),
  origination_fee_basis_points integer not null default 0 check (origination_fee_basis_points between 0 and 10000),
  early_repayment_allowed boolean not null default true,
  late_fee_basis_points integer not null default 0 check (late_fee_basis_points between 0 and 10000),
  maximum_late_fee_minor_units bigint not null default 0 check (maximum_late_fee_minor_units >= 0),
  status text not null default 'draft' check (status in ('draft','active','paused','retired')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_bank_loan_products_catalog_idx on rim_private.bank_loan_products(bank_id,status,created_at desc);

create table if not exists rim_private.bank_audit_events (
  id bigint generated always as identity primary key,
  bank_id uuid not null references rim_private.banks(id) on delete restrict,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (length(action) between 1 and 80),
  subject_type text not null check (length(subject_type) between 1 and 40),
  subject_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists rim_bank_audit_events_bank_created_idx on rim_private.bank_audit_events(bank_id,created_at desc,id desc);

alter table rim_private.banks enable row level security;
alter table rim_private.bank_members enable row level security;
alter table rim_private.bank_deposit_products enable row level security;
alter table rim_private.bank_loan_products enable row level security;
alter table rim_private.bank_audit_events enable row level security;
revoke all on rim_private.banks,rim_private.bank_members,rim_private.bank_deposit_products,rim_private.bank_loan_products,rim_private.bank_audit_events from public,anon,authenticated;
grant select,insert,update,delete on rim_private.banks,rim_private.bank_members,rim_private.bank_deposit_products,rim_private.bank_loan_products,rim_private.bank_audit_events to service_role;
grant usage,select on sequence rim_private.bank_audit_events_id_seq to service_role;

create or replace function rim_private.guard_bank_audit_event()
returns trigger language plpgsql security invoker
set search_path = pg_catalog, rim_private
as $$
begin
  raise exception 'bank_audit_events_are_append_only' using errcode='55000';
end;
$$;
drop trigger if exists bank_audit_events_append_only on rim_private.bank_audit_events;
create trigger bank_audit_events_append_only before update or delete on rim_private.bank_audit_events
for each row execute function rim_private.guard_bank_audit_event();

create or replace function rim_private.bank_has_permission(p_bank_id uuid,p_roles text[])
returns boolean language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
  select auth.uid() is not null and exists (
    select 1 from rim_private.bank_members m
    where m.bank_id=p_bank_id and m.user_id=auth.uid() and m.role=any(p_roles)
  );
$$;
revoke all on function rim_private.bank_has_permission(uuid,text[]) from public,anon,authenticated;

create or replace function public.rim_bank_create(p_name text,p_short_name text,p_description text default '')
returns uuid language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_id uuid:=gen_random_uuid(); v_slug text;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_name is null or length(btrim(p_name)) not between 3 and 80
     or p_short_name is null or length(btrim(p_short_name)) not between 2 and 24
     or length(coalesce(p_description,''))>1000 then raise exception 'invalid_bank_profile' using errcode='22023'; end if;
  v_slug:=lower(regexp_replace(btrim(p_name),'[^a-zA-Z0-9]+','-','g'));
  v_slug:=trim(both '-' from v_slug);
  if length(v_slug)<3 then v_slug:='bank'; end if;
  v_slug:=left(v_slug,65)||'-'||left(v_id::text,8);
  insert into rim_private.banks(id,slug,name,short_name,description,owner_user_id)
    values(v_id,v_slug,btrim(p_name),btrim(p_short_name),coalesce(btrim(p_description),''),v_actor);
  insert into rim_private.bank_members(bank_id,user_id,role,invited_by) values(v_id,v_actor,'owner',v_actor);
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_id,v_actor,'bank.created','bank',v_id,jsonb_build_object('status','pending_review'));
  return v_id;
end;
$$;

create or replace function public.rim_bank_list()
returns table(bank_id uuid,slug text,name text,short_name text,description text,status text,
  deposit_product_count bigint,loan_product_count bigint,created_at timestamptz)
language sql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
  select b.id,b.slug,b.name,b.short_name,b.description,b.status,
    (select count(*) from rim_private.bank_deposit_products p where p.bank_id=b.id and p.status='active'),
    (select count(*) from rim_private.bank_loan_products p where p.bank_id=b.id and p.status='active'),
    b.created_at
  from rim_private.banks b where b.status='active' order by b.created_at desc,b.id;
$$;

create or replace function public.rim_bank_my_banks()
returns table(bank_id uuid,slug text,name text,short_name text,description text,bank_status text,member_role text,created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  return query select b.id,b.slug,b.name,b.short_name,b.description,b.status,m.role,b.created_at
    from rim_private.bank_members m join rim_private.banks b on b.id=m.bank_id
    where m.user_id=v_actor order by b.created_at desc,b.id;
end;
$$;

create or replace function public.rim_bank_add_member(p_bank_id uuid,p_user_id uuid,p_role text)
returns boolean language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid();
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_bank_id is null or p_user_id is null or p_role not in ('chair','director','credit_manager','cashier','analyst','auditor') then
    raise exception 'invalid_bank_member' using errcode='22023';
  end if;
  if not rim_private.bank_has_permission(p_bank_id,array['owner']::text[]) then raise exception 'bank_owner_required' using errcode='42501'; end if;
  if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'bank_member_user_not_found' using errcode='P0002'; end if;
  insert into rim_private.bank_members(bank_id,user_id,role,invited_by)
    values(p_bank_id,p_user_id,p_role,v_actor)
    on conflict(bank_id,user_id) do update set role=excluded.role,invited_by=excluded.invited_by,updated_at=now()
    where rim_private.bank_members.role <> 'owner';
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(p_bank_id,v_actor,'member.role_changed','user',p_user_id,jsonb_build_object('role',p_role));
  return true;
end;
$$;

create or replace function public.rim_bank_list_members(p_bank_id uuid)
returns table(user_id uuid,member_role text,created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','analyst','auditor']::text[]) then raise exception 'bank_membership_required' using errcode='42501'; end if;
  return query select m.user_id,m.role,m.created_at from rim_private.bank_members m
    where m.bank_id=p_bank_id order by m.created_at,m.user_id;
end;
$$;

create or replace function public.rim_bank_set_status(p_bank_id uuid,p_status text)
returns boolean language plpgsql security definer
set search_path = pg_catalog, public, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_old text;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from public.app_user_roles r where r.user_id=v_actor and r.role in ('admin','superadmin')) then raise exception 'bank_platform_admin_required' using errcode='42501'; end if;
  if p_status not in ('active','paused','resolution','closed') then raise exception 'invalid_bank_status' using errcode='22023'; end if;
  select status into v_old from rim_private.banks where id=p_bank_id for update;
  if not found then raise exception 'bank_not_found' using errcode='P0002'; end if;
  if v_old='closed' and p_status<>'closed' then raise exception 'closed_bank_cannot_reopen' using errcode='55000'; end if;
  update rim_private.banks set status=p_status,updated_at=now(),closed_at=case when p_status='closed' then coalesce(closed_at,now()) else null end where id=p_bank_id;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(p_bank_id,v_actor,'bank.status_changed','bank',p_bank_id,jsonb_build_object('from',v_old,'to',p_status));
  return true;
end;
$$;

create or replace function public.rim_bank_create_deposit_product(
  p_bank_id uuid,p_name text,p_currency_code text,p_minimum_principal_minor_units bigint,p_maximum_principal_minor_units bigint,
  p_annual_rate_basis_points integer,p_term_days integer,p_day_count_basis smallint default 365,p_compounding text default 'simple',
  p_early_withdrawal_allowed boolean default false,p_early_withdrawal_penalty_basis_points integer default 0
) returns uuid language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director']::text[]) then raise exception 'bank_product_management_required' using errcode='42501'; end if;
  if p_name is null or length(btrim(p_name)) not between 3 and 80
     or p_minimum_principal_minor_units is null or p_minimum_principal_minor_units<=0
     or p_maximum_principal_minor_units is null or p_maximum_principal_minor_units<p_minimum_principal_minor_units
     or p_annual_rate_basis_points not between 0 and 100000
     or p_term_days not between 1 and 3650
     or p_day_count_basis not in (360,365,366)
     or p_compounding not in ('simple','daily')
     or p_early_withdrawal_allowed is null
     or p_early_withdrawal_penalty_basis_points not between 0 and 10000 then
    raise exception 'invalid_deposit_product' using errcode='22023';
  end if;
  if not exists(select 1 from rim_private.financial_currencies c where c.currency_code=p_currency_code and c.status='active') then raise exception 'bank_product_currency_inactive' using errcode='22023'; end if;
  insert into rim_private.bank_deposit_products(bank_id,name,currency_code,minimum_principal_minor_units,maximum_principal_minor_units,
    annual_rate_basis_points,term_days,day_count_basis,compounding,early_withdrawal_allowed,early_withdrawal_penalty_basis_points,created_by)
  values(p_bank_id,btrim(p_name),p_currency_code,p_minimum_principal_minor_units,p_maximum_principal_minor_units,
    p_annual_rate_basis_points,p_term_days,p_day_count_basis,p_compounding,p_early_withdrawal_allowed,p_early_withdrawal_penalty_basis_points,v_actor)
  returning id into v_id;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(p_bank_id,v_actor,'deposit_product.created','deposit_product',v_id,jsonb_build_object('currency_code',p_currency_code,'term_days',p_term_days,'rate_bps',p_annual_rate_basis_points));
  return v_id;
end;
$$;

create or replace function public.rim_bank_create_loan_product(
  p_bank_id uuid,p_name text,p_currency_code text,p_minimum_principal_minor_units bigint,p_maximum_principal_minor_units bigint,
  p_annual_rate_basis_points integer,p_term_months integer,p_repayment_method text default 'annuity',
  p_origination_fee_basis_points integer default 0,p_early_repayment_allowed boolean default true,
  p_late_fee_basis_points integer default 0,p_maximum_late_fee_minor_units bigint default 0
) returns uuid language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','credit_manager']::text[]) then raise exception 'bank_credit_management_required' using errcode='42501'; end if;
  if p_name is null or length(btrim(p_name)) not between 3 and 80
     or p_minimum_principal_minor_units is null or p_minimum_principal_minor_units<=0
     or p_maximum_principal_minor_units is null or p_maximum_principal_minor_units<p_minimum_principal_minor_units
     or p_annual_rate_basis_points not between 0 and 100000
     or p_term_months not between 1 and 360
     or p_repayment_method not in ('annuity','equal_principal')
     or p_origination_fee_basis_points not between 0 and 10000
     or p_early_repayment_allowed is null
     or p_late_fee_basis_points not between 0 and 10000
     or p_maximum_late_fee_minor_units is null or p_maximum_late_fee_minor_units<0 then
    raise exception 'invalid_loan_product' using errcode='22023';
  end if;
  if not exists(select 1 from rim_private.financial_currencies c where c.currency_code=p_currency_code and c.status='active') then raise exception 'bank_product_currency_inactive' using errcode='22023'; end if;
  insert into rim_private.bank_loan_products(bank_id,name,currency_code,minimum_principal_minor_units,maximum_principal_minor_units,
    annual_rate_basis_points,term_months,repayment_method,origination_fee_basis_points,early_repayment_allowed,late_fee_basis_points,maximum_late_fee_minor_units,created_by)
  values(p_bank_id,btrim(p_name),p_currency_code,p_minimum_principal_minor_units,p_maximum_principal_minor_units,
    p_annual_rate_basis_points,p_term_months,p_repayment_method,p_origination_fee_basis_points,p_early_repayment_allowed,p_late_fee_basis_points,p_maximum_late_fee_minor_units,v_actor)
  returning id into v_id;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(p_bank_id,v_actor,'loan_product.created','loan_product',v_id,jsonb_build_object('currency_code',p_currency_code,'term_months',p_term_months,'rate_bps',p_annual_rate_basis_points));
  return v_id;
end;
$$;

create or replace function public.rim_bank_set_product_status(p_product_id uuid,p_product_type text,p_status text)
returns boolean language plpgsql security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare v_actor uuid:=auth.uid(); v_bank_id uuid; v_old text;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_product_type='deposit' then
    select bank_id,status into v_bank_id,v_old from rim_private.bank_deposit_products where id=p_product_id for update;
  elsif p_product_type='loan' then
    select bank_id,status into v_bank_id,v_old from rim_private.bank_loan_products where id=p_product_id for update;
  else raise exception 'invalid_bank_product_type' using errcode='22023';
  end if;
  if v_bank_id is null then raise exception 'bank_product_not_found' using errcode='P0002'; end if;
  if not rim_private.bank_has_permission(v_bank_id,array['owner','chair','director']::text[]) then raise exception 'bank_product_management_required' using errcode='42501'; end if;
  if p_status not in ('draft','active','paused','retired') then raise exception 'invalid_bank_product_status' using errcode='22023'; end if;
  if p_status='active' and not exists(select 1 from rim_private.banks where id=v_bank_id and status='active') then raise exception 'bank_not_active' using errcode='55000'; end if;
  if p_product_type='deposit' then update rim_private.bank_deposit_products set status=p_status,updated_at=now() where id=p_product_id;
  else update rim_private.bank_loan_products set status=p_status,updated_at=now() where id=p_product_id; end if;
  insert into rim_private.bank_audit_events(bank_id,actor_user_id,action,subject_type,subject_id,details)
    values(v_bank_id,v_actor,'product.status_changed',p_product_type||'_product',p_product_id,jsonb_build_object('from',v_old,'to',p_status));
  return true;
end;
$$;

create or replace function public.rim_bank_list_deposit_products(p_bank_id uuid)
returns table(product_id uuid,bank_id uuid,product_name text,currency_code text,currency_name text,fraction_digits smallint,
  minimum_principal_minor_units bigint,maximum_principal_minor_units bigint,annual_rate_basis_points integer,term_days integer,
  day_count_basis smallint,compounding text,early_withdrawal_allowed boolean,early_withdrawal_penalty_basis_points integer,product_status text)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from rim_private.banks where id=p_bank_id and status='active')
     and not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','analyst','auditor']::text[]) then
    raise exception 'bank_not_found_or_forbidden' using errcode='42501';
  end if;
  return query select p.id,p.bank_id,p.name,p.currency_code,c.name,c.fraction_digits,p.minimum_principal_minor_units,p.maximum_principal_minor_units,
    p.annual_rate_basis_points,p.term_days,p.day_count_basis,p.compounding,p.early_withdrawal_allowed,p.early_withdrawal_penalty_basis_points,p.status
  from rim_private.bank_deposit_products p join rim_private.financial_currencies c on c.currency_code=p.currency_code
  where p.bank_id=p_bank_id and (p.status='active' or rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','analyst','auditor']::text[]))
  order by p.created_at desc,p.id;
end;
$$;

create or replace function public.rim_bank_list_loan_products(p_bank_id uuid)
returns table(product_id uuid,bank_id uuid,product_name text,currency_code text,currency_name text,fraction_digits smallint,
  minimum_principal_minor_units bigint,maximum_principal_minor_units bigint,annual_rate_basis_points integer,term_months integer,
  repayment_method text,origination_fee_basis_points integer,early_repayment_allowed boolean,late_fee_basis_points integer,
  maximum_late_fee_minor_units bigint,product_status text)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists(select 1 from rim_private.banks where id=p_bank_id and status='active')
     and not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','credit_manager','analyst','auditor']::text[]) then
    raise exception 'bank_not_found_or_forbidden' using errcode='42501';
  end if;
  return query select p.id,p.bank_id,p.name,p.currency_code,c.name,c.fraction_digits,p.minimum_principal_minor_units,p.maximum_principal_minor_units,
    p.annual_rate_basis_points,p.term_months,p.repayment_method,p.origination_fee_basis_points,p.early_repayment_allowed,
    p.late_fee_basis_points,p.maximum_late_fee_minor_units,p.status
  from rim_private.bank_loan_products p join rim_private.financial_currencies c on c.currency_code=p.currency_code
  where p.bank_id=p_bank_id and (p.status='active' or rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','credit_manager','analyst','auditor']::text[]))
  order by p.created_at desc,p.id;
end;
$$;

create or replace function public.rim_bank_audit(p_bank_id uuid,p_limit integer default 50)
returns table(event_id bigint,actor_user_id uuid,action text,subject_type text,subject_id uuid,details jsonb,created_at timestamptz)
language plpgsql stable security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not rim_private.bank_has_permission(p_bank_id,array['owner','chair','director','auditor']::text[]) then raise exception 'bank_audit_permission_required' using errcode='42501'; end if;
  return query select e.id,e.actor_user_id,e.action,e.subject_type,e.subject_id,e.details,e.created_at
    from rim_private.bank_audit_events e where e.bank_id=p_bank_id
    order by e.created_at desc,e.id desc limit least(greatest(coalesce(p_limit,50),1),100);
end;
$$;

revoke all on function public.rim_bank_create(text,text,text) from public,anon,authenticated;
revoke all on function public.rim_bank_list() from public,anon,authenticated;
revoke all on function public.rim_bank_my_banks() from public,anon,authenticated;
revoke all on function public.rim_bank_add_member(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.rim_bank_list_members(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_set_status(uuid,text) from public,anon,authenticated;
revoke all on function public.rim_bank_create_deposit_product(uuid,text,text,bigint,bigint,integer,integer,smallint,text,boolean,integer) from public,anon,authenticated;
revoke all on function public.rim_bank_create_loan_product(uuid,text,text,bigint,bigint,integer,integer,text,integer,boolean,integer,bigint) from public,anon,authenticated;
revoke all on function public.rim_bank_set_product_status(uuid,text,text) from public,anon,authenticated;
revoke all on function public.rim_bank_list_deposit_products(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_list_loan_products(uuid) from public,anon,authenticated;
revoke all on function public.rim_bank_audit(uuid,integer) from public,anon,authenticated;

grant execute on function public.rim_bank_create(text,text,text) to authenticated;
grant execute on function public.rim_bank_list() to authenticated;
grant execute on function public.rim_bank_my_banks() to authenticated;
grant execute on function public.rim_bank_add_member(uuid,uuid,text) to authenticated;
grant execute on function public.rim_bank_list_members(uuid) to authenticated;
grant execute on function public.rim_bank_set_status(uuid,text) to authenticated;
grant execute on function public.rim_bank_create_deposit_product(uuid,text,text,bigint,bigint,integer,integer,smallint,text,boolean,integer) to authenticated;
grant execute on function public.rim_bank_create_loan_product(uuid,text,text,bigint,bigint,integer,integer,text,integer,boolean,integer,bigint) to authenticated;
grant execute on function public.rim_bank_set_product_status(uuid,text,text) to authenticated;
grant execute on function public.rim_bank_list_deposit_products(uuid) to authenticated;
grant execute on function public.rim_bank_list_loan_products(uuid) to authenticated;
grant execute on function public.rim_bank_audit(uuid,integer) to authenticated;

commit;