-- STAGED ONLY — Central Bank monetary-policy persistence.
-- This file is NOT an executable migration and is NOT deployed.
-- Promote only after full local migration replay and production schema parity.
begin;

create table if not exists rim_private.rcb_official_appointments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('chair','policy_member','supervisor')),
  appointed_by uuid not null references auth.users(id) on delete restrict,
  appointment_reason text not null check (length(btrim(appointment_reason)) between 3 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete restrict,
  revoke_reason text,
  check (
    (revoked_at is null and revoked_by is null and revoke_reason is null)
    or
    (revoked_at is not null and revoked_by is not null and length(btrim(coalesce(revoke_reason,''))) between 3 and 1000)
  )
);
create unique index if not exists rcb_one_active_appointment_per_user_role
  on rim_private.rcb_official_appointments(user_id,role) where revoked_at is null;
create unique index if not exists rcb_one_active_chair
  on rim_private.rcb_official_appointments(role) where role='chair' and revoked_at is null;
create index if not exists rcb_official_appointments_user_history
  on rim_private.rcb_official_appointments(user_id,created_at desc);

create table if not exists rim_private.rcb_policy_decisions (
  id uuid primary key default gen_random_uuid(),
  currency_code text not null references rim_private.financial_currencies(currency_code) on delete restrict,
  version bigint not null check (version > 0),
  previous_policy_rate_basis_points integer not null check (previous_policy_rate_basis_points between 0 and 100000),
  policy_rate_basis_points integer not null check (policy_rate_basis_points between 0 and 100000),
  reserve_ratio_basis_points integer not null check (reserve_ratio_basis_points between 0 and 10000),
  deposit_facility_rate_basis_points integer not null check (deposit_facility_rate_basis_points between 0 and 100000),
  lending_facility_rate_basis_points integer not null check (lending_facility_rate_basis_points between 0 and 100000),
  effective_at timestamptz not null,
  reason text not null check (length(btrim(reason)) between 3 and 1000),
  decided_by uuid not null references auth.users(id) on delete restrict,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,200}$'),
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default clock_timestamp(),
  unique(currency_code,version),
  unique(decided_by,idempotency_key),
  check (deposit_facility_rate_basis_points <= policy_rate_basis_points),
  check (lending_facility_rate_basis_points >= policy_rate_basis_points)
);
create index if not exists rcb_policy_decisions_history
  on rim_private.rcb_policy_decisions(currency_code,version desc);

create table if not exists rim_private.rcb_audit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  event_action text not null check (event_action in ('official_appointed','official_revoked','policy_decision_recorded')),
  subject_type text not null,
  subject_id uuid not null,
  reason text not null,
  before_state jsonb not null default '{}'::jsonb,
  after_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists rcb_audit_events_history
  on rim_private.rcb_audit_events(created_at desc,id desc);

alter table rim_private.rcb_official_appointments enable row level security;
alter table rim_private.rcb_policy_decisions enable row level security;
alter table rim_private.rcb_audit_events enable row level security;
revoke all on rim_private.rcb_official_appointments,rim_private.rcb_policy_decisions,rim_private.rcb_audit_events from public,anon,authenticated;

create or replace function rim_private.rcb_reject_mutation()
returns trigger language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'rcb_append_only_record' using errcode='55000';
end;
$$;

drop trigger if exists rcb_policy_decisions_immutable on rim_private.rcb_policy_decisions;
create trigger rcb_policy_decisions_immutable
before update or delete on rim_private.rcb_policy_decisions
for each row execute function rim_private.rcb_reject_mutation();

drop trigger if exists rcb_audit_events_immutable on rim_private.rcb_audit_events;
create trigger rcb_audit_events_immutable
before update or delete on rim_private.rcb_audit_events
for each row execute function rim_private.rcb_reject_mutation();

create or replace function public.rim_rcb_set_official(
  p_user_id uuid,
  p_role text,
  p_active boolean,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid := auth.uid();
  v_existing rim_private.rcb_official_appointments%rowtype;
  v_appointment_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists (
    select 1 from public.app_user_roles r
    where r.user_id=v_actor and r.role='superadmin'
  ) then raise exception 'rcb_appointment_owner_required' using errcode='42501'; end if;
  if p_user_id is null or p_role is null or p_role not in ('chair','policy_member','supervisor')
     or p_active is null or p_reason is null or length(btrim(p_reason)) not between 3 and 1000 then
    raise exception 'invalid_rcb_appointment' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users u where u.id=p_user_id) then
    raise exception 'rcb_user_not_found' using errcode='P0002';
  end if;

  select * into v_existing
  from rim_private.rcb_official_appointments
  where user_id=p_user_id and role=p_role and revoked_at is null
  for update;

  if p_active then
    if found then return v_existing.id; end if;
    insert into rim_private.rcb_official_appointments(user_id,role,appointed_by,appointment_reason)
    values(p_user_id,p_role,v_actor,p_reason)
    returning id into v_appointment_id;
    insert into rim_private.rcb_audit_events(actor_user_id,event_action,subject_type,subject_id,reason,after_state)
    values(v_actor,'official_appointed','rcb_official_appointment',v_appointment_id,p_reason,
      jsonb_build_object('user_id',p_user_id,'role',p_role,'active',true));
    return v_appointment_id;
  end if;

  if not found then raise exception 'active_rcb_appointment_not_found' using errcode='P0002'; end if;
  update rim_private.rcb_official_appointments
  set revoked_at=clock_timestamp(),revoked_by=v_actor,revoke_reason=p_reason
  where id=v_existing.id;
  insert into rim_private.rcb_audit_events(actor_user_id,action,subject_type,subject_id,reason,before_state,after_state)
  values(v_actor,'official_revoked','rcb_official_appointment',v_existing.id,p_reason,
    jsonb_build_object('user_id',p_user_id,'role',p_role,'active',true),
    jsonb_build_object('user_id',p_user_id,'role',p_role,'active',false));
  return v_existing.id;
end;
$$;

create or replace function public.rim_rcb_record_policy_decision(
  p_currency_code text,
  p_policy_rate_basis_points integer,
  p_reserve_ratio_basis_points integer,
  p_deposit_facility_rate_basis_points integer,
  p_lending_facility_rate_basis_points integer,
  p_effective_at timestamptz,
  p_reason text,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid := auth.uid();
  v_currency text := upper(btrim(coalesce(p_currency_code,'')));
  v_existing rim_private.rcb_policy_decisions%rowtype;
  v_previous integer := 0;
  v_version bigint;
  v_previous_effective_at timestamptz;
  v_hash text;
  v_decision_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists (
    select 1 from rim_private.rcb_official_appointments a
    where a.user_id=v_actor and a.role='chair' and a.revoked_at is null
  ) then raise exception 'rcb_chair_required' using errcode='42501'; end if;
  if v_currency !~ '^[A-Z][A-Z0-9_-]{1,11}$'
     or p_policy_rate_basis_points is null or p_policy_rate_basis_points not between 0 and 100000
     or p_reserve_ratio_basis_points is null or p_reserve_ratio_basis_points not between 0 and 10000
     or p_deposit_facility_rate_basis_points is null or p_deposit_facility_rate_basis_points not between 0 and p_policy_rate_basis_points
     or p_lending_facility_rate_basis_points is null or p_lending_facility_rate_basis_points not between p_policy_rate_basis_points and 100000
     or p_effective_at is null
     or p_reason is null or length(btrim(p_reason)) not between 3 and 1000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_rcb_policy_decision' using errcode='22023';
  end if;

  v_hash := encode(sha256(convert_to(concat_ws('|',v_currency,p_policy_rate_basis_points,p_reserve_ratio_basis_points,
    p_deposit_facility_rate_basis_points,p_lending_facility_rate_basis_points,
    (p_effective_at at time zone 'UTC')::text,btrim(p_reason)),'UTF8')),'hex');

  select * into v_existing from rim_private.rcb_policy_decisions
  where decided_by=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('decision_id',v_existing.id,'version',v_existing.version,'replayed',true);
  end if;

  if p_effective_at < clock_timestamp() then
    raise exception 'rcb_policy_effective_time_in_past' using errcode='22023';
  end if;

  perform 1 from rim_private.financial_currencies c
  where c.currency_code=v_currency and c.status='active'
  for update;
  if not found then raise exception 'rcb_currency_not_active' using errcode='P0002'; end if;

  -- Recheck after the currency lock so concurrent idempotent retries serialize.
  select * into v_existing from rim_private.rcb_policy_decisions
  where decided_by=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('decision_id',v_existing.id,'version',v_existing.version,'replayed',true);
  end if;

  if p_effective_at < clock_timestamp() then
    raise exception 'rcb_policy_effective_time_in_past' using errcode='22023';
  end if;

  select coalesce(max(version),0),coalesce((array_agg(policy_rate_basis_points order by version desc))[1],0),max(effective_at)
  into v_version,v_previous,v_previous_effective_at
  from rim_private.rcb_policy_decisions
  where currency_code=v_currency;
  if v_previous_effective_at is not null and p_effective_at <= v_previous_effective_at then
    raise exception 'rcb_policy_effective_time_not_monotonic' using errcode='22023';
  end if;
  v_version := v_version+1;

  insert into rim_private.rcb_policy_decisions(
    currency_code,version,previous_policy_rate_basis_points,policy_rate_basis_points,
    reserve_ratio_basis_points,deposit_facility_rate_basis_points,lending_facility_rate_basis_points,
    effective_at,reason,decided_by,idempotency_key,request_hash
  ) values (
    v_currency,v_version,v_previous,p_policy_rate_basis_points,p_reserve_ratio_basis_points,
    p_deposit_facility_rate_basis_points,p_lending_facility_rate_basis_points,
    p_effective_at,btrim(p_reason),v_actor,p_idempotency_key,v_hash
  ) returning id into v_decision_id;

  insert into rim_private.rcb_audit_events(actor_user_id,action,subject_type,subject_id,reason,before_state,after_state)
  values(v_actor,'policy_decision_recorded','rcb_policy_decision',v_decision_id,btrim(p_reason),
    jsonb_build_object('currency_code',v_currency,'policy_rate_basis_points',v_previous),
    jsonb_build_object('currency_code',v_currency,'version',v_version,
      'policy_rate_basis_points',p_policy_rate_basis_points,
      'reserve_ratio_basis_points',p_reserve_ratio_basis_points,
      'deposit_facility_rate_basis_points',p_deposit_facility_rate_basis_points,
      'lending_facility_rate_basis_points',p_lending_facility_rate_basis_points,
      'effective_at',p_effective_at));
  return jsonb_build_object('decision_id',v_decision_id,'version',v_version,'replayed',false);
end;
$$;

create or replace function public.rim_rcb_policy_history(
  p_currency_code text,
  p_limit integer default 50
) returns table(
  decision_id uuid,
  currency_code text,
  version bigint,
  previous_policy_rate_basis_points integer,
  policy_rate_basis_points integer,
  reserve_ratio_basis_points integer,
  deposit_facility_rate_basis_points integer,
  lending_facility_rate_basis_points integer,
  effective_at timestamptz,
  reason text,
  decided_by uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_currency_code is null or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'invalid_rcb_history_query' using errcode='22023';
  end if;
  return query
    select d.id,d.currency_code,d.version,d.previous_policy_rate_basis_points,d.policy_rate_basis_points,
      d.reserve_ratio_basis_points,d.deposit_facility_rate_basis_points,d.lending_facility_rate_basis_points,
      d.effective_at,d.reason,d.decided_by,d.created_at
    from rim_private.rcb_policy_decisions d
    where d.currency_code=upper(btrim(p_currency_code))
    order by d.version desc
    limit p_limit;
end;
$$;

revoke all on function public.rim_rcb_set_official(uuid,text,boolean,text) from public,anon,authenticated;
revoke all on function public.rim_rcb_record_policy_decision(text,integer,integer,integer,integer,timestamptz,text,text) from public,anon,authenticated;
revoke all on function public.rim_rcb_policy_history(text,integer) from public,anon,authenticated;
grant execute on function public.rim_rcb_set_official(uuid,text,boolean,text) to authenticated;
grant execute on function public.rim_rcb_record_policy_decision(text,integer,integer,integer,integer,timestamptz,text,text) to authenticated;
grant execute on function public.rim_rcb_policy_history(text,integer) to authenticated;

commit;
),
  created_at timestamptz not null default clock_timestamp(),
  unique(currency_code,version),
  unique(decided_by,idempotency_key),
  check (deposit_facility_rate_basis_points <= policy_rate_basis_points),
  check (lending_facility_rate_basis_points >= policy_rate_basis_points)
);
create index if not exists rcb_policy_decisions_history
  on rim_private.rcb_policy_decisions(currency_code,version desc);

create table if not exists rim_private.rcb_audit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('official_appointed','official_revoked','policy_decision_recorded')),
  subject_type text not null,
  subject_id uuid not null,
  reason text not null,
  before_state jsonb not null default '{}'::jsonb,
  after_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);
create index if not exists rcb_audit_events_history
  on rim_private.rcb_audit_events(created_at desc,id desc);

alter table rim_private.rcb_official_appointments enable row level security;
alter table rim_private.rcb_policy_decisions enable row level security;
alter table rim_private.rcb_audit_events enable row level security;
revoke all on rim_private.rcb_official_appointments,rim_private.rcb_policy_decisions,rim_private.rcb_audit_events from public,anon,authenticated;

create or replace function rim_private.rcb_reject_mutation()
returns trigger language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception 'rcb_append_only_record' using errcode='55000';
end;
$$;

drop trigger if exists rcb_policy_decisions_immutable on rim_private.rcb_policy_decisions;
create trigger rcb_policy_decisions_immutable
before update or delete on rim_private.rcb_policy_decisions
for each row execute function rim_private.rcb_reject_mutation();

drop trigger if exists rcb_audit_events_immutable on rim_private.rcb_audit_events;
create trigger rcb_audit_events_immutable
before update or delete on rim_private.rcb_audit_events
for each row execute function rim_private.rcb_reject_mutation();

create or replace function public.rim_rcb_set_official(
  p_user_id uuid,
  p_role text,
  p_active boolean,
  p_reason text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid := auth.uid();
  v_existing rim_private.rcb_official_appointments%rowtype;
  v_appointment_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists (
    select 1 from public.app_user_roles r
    where r.user_id=v_actor and r.role='superadmin'
  ) then raise exception 'rcb_appointment_owner_required' using errcode='42501'; end if;
  if p_user_id is null or p_role is null or p_role not in ('chair','policy_member','supervisor')
     or p_active is null or p_reason is null or length(btrim(p_reason)) not between 3 and 1000 then
    raise exception 'invalid_rcb_appointment' using errcode='22023';
  end if;
  if not exists(select 1 from auth.users u where u.id=p_user_id) then
    raise exception 'rcb_user_not_found' using errcode='P0002';
  end if;

  select * into v_existing
  from rim_private.rcb_official_appointments
  where user_id=p_user_id and role=p_role and revoked_at is null
  for update;

  if p_active then
    if found then return v_existing.id; end if;
    insert into rim_private.rcb_official_appointments(user_id,role,appointed_by,appointment_reason)
    values(p_user_id,p_role,v_actor,p_reason)
    returning id into v_appointment_id;
    insert into rim_private.rcb_audit_events(actor_user_id,action,subject_type,subject_id,reason,after_state)
    values(v_actor,'official_appointed','rcb_official_appointment',v_appointment_id,p_reason,
      jsonb_build_object('user_id',p_user_id,'role',p_role,'active',true));
    return v_appointment_id;
  end if;

  if not found then raise exception 'active_rcb_appointment_not_found' using errcode='P0002'; end if;
  update rim_private.rcb_official_appointments
  set revoked_at=clock_timestamp(),revoked_by=v_actor,revoke_reason=p_reason
  where id=v_existing.id;
  insert into rim_private.rcb_audit_events(actor_user_id,action,subject_type,subject_id,reason,before_state,after_state)
  values(v_actor,'official_revoked','rcb_official_appointment',v_existing.id,p_reason,
    jsonb_build_object('user_id',p_user_id,'role',p_role,'active',true),
    jsonb_build_object('user_id',p_user_id,'role',p_role,'active',false));
  return v_existing.id;
end;
$$;

create or replace function public.rim_rcb_record_policy_decision(
  p_currency_code text,
  p_policy_rate_basis_points integer,
  p_reserve_ratio_basis_points integer,
  p_deposit_facility_rate_basis_points integer,
  p_lending_facility_rate_basis_points integer,
  p_effective_at timestamptz,
  p_reason text,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, auth, rim_private
as $$
declare
  v_actor uuid := auth.uid();
  v_currency text := upper(btrim(coalesce(p_currency_code,'')));
  v_existing rim_private.rcb_policy_decisions%rowtype;
  v_previous integer := 0;
  v_version bigint;
  v_previous_effective_at timestamptz;
  v_hash text;
  v_decision_id uuid;
begin
  if v_actor is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if not exists (
    select 1 from rim_private.rcb_official_appointments a
    where a.user_id=v_actor and a.role='chair' and a.revoked_at is null
  ) then raise exception 'rcb_chair_required' using errcode='42501'; end if;
  if v_currency !~ '^[A-Z][A-Z0-9_-]{1,11}$'
     or p_policy_rate_basis_points is null or p_policy_rate_basis_points not between 0 and 100000
     or p_reserve_ratio_basis_points is null or p_reserve_ratio_basis_points not between 0 and 10000
     or p_deposit_facility_rate_basis_points is null or p_deposit_facility_rate_basis_points not between 0 and p_policy_rate_basis_points
     or p_lending_facility_rate_basis_points is null or p_lending_facility_rate_basis_points not between p_policy_rate_basis_points and 100000
     or p_effective_at is null
     or p_reason is null or length(btrim(p_reason)) not between 3 and 1000
     or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,200}$' then
    raise exception 'invalid_rcb_policy_decision' using errcode='22023';
  end if;

  v_hash := md5(concat_ws('|',v_currency,p_policy_rate_basis_points,p_reserve_ratio_basis_points,
    p_deposit_facility_rate_basis_points,p_lending_facility_rate_basis_points,
    (p_effective_at at time zone 'UTC')::text,btrim(p_reason)));

  select * into v_existing from rim_private.rcb_policy_decisions
  where decided_by=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('decision_id',v_existing.id,'version',v_existing.version,'replayed',true);
  end if;

  if p_effective_at < clock_timestamp() then
    raise exception 'rcb_policy_effective_time_in_past' using errcode='22023';
  end if;

  perform 1 from rim_private.financial_currencies c
  where c.currency_code=v_currency and c.status='active'
  for update;
  if not found then raise exception 'rcb_currency_not_active' using errcode='P0002'; end if;

  -- Recheck after the currency lock so concurrent idempotent retries serialize.
  select * into v_existing from rim_private.rcb_policy_decisions
  where decided_by=v_actor and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.request_hash<>v_hash then
      raise exception 'idempotency_key_payload_mismatch' using errcode='22023';
    end if;
    return jsonb_build_object('decision_id',v_existing.id,'version',v_existing.version,'replayed',true);
  end if;

  if p_effective_at < clock_timestamp() then
    raise exception 'rcb_policy_effective_time_in_past' using errcode='22023';
  end if;

  select coalesce(max(version),0),coalesce((array_agg(policy_rate_basis_points order by version desc))[1],0),max(effective_at)
  into v_version,v_previous,v_previous_effective_at
  from rim_private.rcb_policy_decisions
  where currency_code=v_currency;
  if v_previous_effective_at is not null and p_effective_at <= v_previous_effective_at then
    raise exception 'rcb_policy_effective_time_not_monotonic' using errcode='22023';
  end if;
  v_version := v_version+1;

  insert into rim_private.rcb_policy_decisions(
    currency_code,version,previous_policy_rate_basis_points,policy_rate_basis_points,
    reserve_ratio_basis_points,deposit_facility_rate_basis_points,lending_facility_rate_basis_points,
    effective_at,reason,decided_by,idempotency_key,request_hash
  ) values (
    v_currency,v_version,v_previous,p_policy_rate_basis_points,p_reserve_ratio_basis_points,
    p_deposit_facility_rate_basis_points,p_lending_facility_rate_basis_points,
    p_effective_at,btrim(p_reason),v_actor,p_idempotency_key,v_hash
  ) returning id into v_decision_id;

  insert into rim_private.rcb_audit_events(actor_user_id,action,subject_type,subject_id,reason,before_state,after_state)
  values(v_actor,'policy_decision_recorded','rcb_policy_decision',v_decision_id,btrim(p_reason),
    jsonb_build_object('currency_code',v_currency,'policy_rate_basis_points',v_previous),
    jsonb_build_object('currency_code',v_currency,'version',v_version,
      'policy_rate_basis_points',p_policy_rate_basis_points,
      'reserve_ratio_basis_points',p_reserve_ratio_basis_points,
      'deposit_facility_rate_basis_points',p_deposit_facility_rate_basis_points,
      'lending_facility_rate_basis_points',p_lending_facility_rate_basis_points,
      'effective_at',p_effective_at));
  return jsonb_build_object('decision_id',v_decision_id,'version',v_version,'replayed',false);
end;
$$;

create or replace function public.rim_rcb_policy_history(
  p_currency_code text,
  p_limit integer default 50
) returns table(
  decision_id uuid,
  currency_code text,
  version bigint,
  previous_policy_rate_basis_points integer,
  policy_rate_basis_points integer,
  reserve_ratio_basis_points integer,
  deposit_facility_rate_basis_points integer,
  lending_facility_rate_basis_points integer,
  effective_at timestamptz,
  reason text,
  decided_by uuid,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, auth, rim_private
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_currency_code is null or p_limit is null or p_limit not between 1 and 100 then
    raise exception 'invalid_rcb_history_query' using errcode='22023';
  end if;
  return query
    select d.id,d.currency_code,d.version,d.previous_policy_rate_basis_points,d.policy_rate_basis_points,
      d.reserve_ratio_basis_points,d.deposit_facility_rate_basis_points,d.lending_facility_rate_basis_points,
      d.effective_at,d.reason,d.decided_by,d.created_at
    from rim_private.rcb_policy_decisions d
    where d.currency_code=upper(btrim(p_currency_code))
    order by d.version desc
    limit p_limit;
end;
$$;

revoke all on function public.rim_rcb_set_official(uuid,text,boolean,text) from public,anon,authenticated;
revoke all on function public.rim_rcb_record_policy_decision(text,integer,integer,integer,integer,timestamptz,text,text) from public,anon,authenticated;
revoke all on function public.rim_rcb_policy_history(text,integer) from public,anon,authenticated;
grant execute on function public.rim_rcb_set_official(uuid,text,boolean,text) to authenticated;
grant execute on function public.rim_rcb_record_policy_decision(text,integer,integer,integer,integer,timestamptz,text,text) to authenticated;
grant execute on function public.rim_rcb_policy_history(text,integer) to authenticated;

commit;
