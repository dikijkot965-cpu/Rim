\set ON_ERROR_STOP on

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'create role authenticated';
  end if;
end $$;
create schema auth;
create function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;

create table public.app_user_roles (
  user_id uuid not null,
  role text not null
);
create table public.rim_e2e_diagnostics (
  id integer primary key,
  user_id uuid not null,
  metadata jsonb not null default '{}'::jsonb
);
alter table public.rim_e2e_diagnostics enable row level security;
grant select on public.app_user_roles to authenticated;
grant select on public.rim_e2e_diagnostics to authenticated;

create policy rim_e2e_diagnostics_read_self
  on public.rim_e2e_diagnostics for select to authenticated
  using (user_id = (select auth.uid()));
create policy rim_e2e_diagnostics_read_superadmin
  on public.rim_e2e_diagnostics for select to authenticated
  using (exists (
    select 1 from public.app_user_roles r
    where r.user_id = (select auth.uid()) and r.role = 'superadmin'
  ));

insert into public.rim_e2e_diagnostics(id,user_id,metadata) values
  (1,'11111111-1111-4111-8111-111111111111','{"kind":"self"}'),
  (2,'22222222-2222-4222-8222-222222222222','{"kind":"other"}');
insert into public.app_user_roles(user_id,role)
values ('22222222-2222-4222-8222-222222222222','superadmin');

\ir ../../supabase/migrations/20261217122905_rim_e2e_diagnostics_read_policy_consolidation.sql

do $$
begin
  if (select count(*) from pg_policies
      where schemaname='public' and tablename='rim_e2e_diagnostics'
        and cmd='SELECT' and roles='{authenticated}') <> 1 then
    raise exception 'expected exactly one authenticated SELECT policy';
  end if;
  if exists (select 1 from pg_policies
      where schemaname='public' and tablename='rim_e2e_diagnostics'
        and policyname in ('rim_e2e_diagnostics_read_self','rim_e2e_diagnostics_read_superadmin')) then
    raise exception 'legacy permissive SELECT policies remain';
  end if;
end
$$;

set request.jwt.claim.sub = '11111111-1111-4111-8111-111111111111';
set role authenticated;
do $$
begin
  if (select count(*) from public.rim_e2e_diagnostics) <> 1 then
    raise exception 'self-read policy exposed rows outside the current user';
  end if;
end
$$;
reset role;

set request.jwt.claim.sub = '22222222-2222-4222-8222-222222222222';
set role authenticated;
do $$
begin
  if (select count(*) from public.rim_e2e_diagnostics) <> 2 then
    raise exception 'superadmin policy did not preserve global diagnostics visibility';
  end if;
end
$$;
reset role;

\echo 'E2E diagnostics policy consolidation integration test passed'
