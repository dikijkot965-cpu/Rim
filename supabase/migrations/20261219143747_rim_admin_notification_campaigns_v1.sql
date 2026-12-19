-- Applied to production RIM Supabase project on 2026-12-19 (migration history: 20261219143747).
-- Retained under supabase/staged as the reviewed SQL source for this deployed change.
create table if not exists public.rim_admin_notification_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  image_url text,
  design text not null default 'winter'
    check (design in ('winter','aurora','imperial','minimal')),
  delivery_mode text not null default 'popup'
    check (delivery_mode in ('message','popup','both')),
  starts_at timestamptz not null default now(),
  repeat_interval_minutes integer not null default 0
    check (repeat_interval_minutes between 0 and 525600),
  max_deliveries integer not null default 1
    check (max_deliveries between 1 and 100),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rim_admin_notification_deliveries (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.rim_admin_notification_campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivery_number integer not null check (delivery_number between 1 and 100),
  delivered_at timestamptz not null default now(),
  unique (campaign_id,user_id,delivery_number)
);

create index if not exists rim_admin_notification_campaigns_due_idx
  on public.rim_admin_notification_campaigns (starts_at)
  where is_active = true;
create index if not exists rim_admin_notification_deliveries_user_idx
  on public.rim_admin_notification_deliveries (user_id,campaign_id,delivered_at desc);

alter table public.rim_admin_notification_campaigns enable row level security;
alter table public.rim_admin_notification_deliveries enable row level security;

drop policy if exists rim_admin_notification_campaigns_superadmin_all
  on public.rim_admin_notification_campaigns;
create policy rim_admin_notification_campaigns_superadmin_all
  on public.rim_admin_notification_campaigns
  for all to authenticated
  using (has_app_permission('manage_roles'))
  with check (has_app_permission('manage_roles'));

drop policy if exists rim_admin_notification_deliveries_superadmin_read
  on public.rim_admin_notification_deliveries;
create policy rim_admin_notification_deliveries_superadmin_read
  on public.rim_admin_notification_deliveries
  for select to authenticated
  using (has_app_permission('manage_roles'));

drop policy if exists rim_admin_notification_campaigns_active_read
  on public.rim_admin_notification_campaigns;
create policy rim_admin_notification_campaigns_active_read
  on public.rim_admin_notification_campaigns
  for select to authenticated
  using (is_active = true and starts_at <= now());

drop policy if exists rim_admin_notification_deliveries_own_read
  on public.rim_admin_notification_deliveries;
create policy rim_admin_notification_deliveries_own_read
  on public.rim_admin_notification_deliveries
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists rim_admin_notification_deliveries_own_insert
  on public.rim_admin_notification_deliveries;
create policy rim_admin_notification_deliveries_own_insert
  on public.rim_admin_notification_deliveries
  for insert to authenticated
  with check (user_id = (select auth.uid()));

grant select, insert, update on public.rim_admin_notification_campaigns to authenticated;
grant select, insert on public.rim_admin_notification_deliveries to authenticated;
grant usage, select on sequence public.rim_admin_notification_deliveries_id_seq to authenticated;

create or replace function public.rim_claim_login_notification_campaigns()
returns table (
  campaign_id uuid,
  title text,
  body text,
  image_url text,
  design text,
  delivery_mode text,
  delivery_number integer
)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  campaign record;
  next_number integer;
  last_number integer;
  last_at timestamptz;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  for campaign in
    select c.*
    from public.rim_admin_notification_campaigns c
    where c.is_active = true and c.starts_at <= now()
    order by c.created_at asc
  loop
    last_number := null;
    last_at := null;
    select d.delivery_number, d.delivered_at
      into last_number, last_at
    from public.rim_admin_notification_deliveries d
    where d.campaign_id = campaign.id and d.user_id = v_user_id
    order by d.delivery_number desc
    limit 1;

    next_number := coalesce(last_number, 0) + 1;
    if next_number > campaign.max_deliveries then
      continue;
    end if;
    if last_at is not null
      and now() < last_at
        + make_interval(mins => campaign.repeat_interval_minutes) then
      continue;
    end if;

    insert into public.rim_admin_notification_deliveries
      (campaign_id,user_id,delivery_number)
    values (campaign.id,v_user_id,next_number)
    on conflict (campaign_id,user_id,delivery_number) do nothing;

    if found then
      if campaign.delivery_mode in ('message','both') then
        insert into public.app_notifications
          (user_id, notification_type, title, body, target_id)
        values
          (v_user_id, 'admin_announcement', campaign.title, campaign.body, campaign.id);
      end if;
      campaign_id := campaign.id;
      title := campaign.title;
      body := campaign.body;
      image_url := campaign.image_url;
      design := campaign.design;
      delivery_mode := campaign.delivery_mode;
      delivery_number := next_number;
      return next;
    end if;
  end loop;
end;
$$;

revoke all on function public.rim_claim_login_notification_campaigns() from public;
grant execute on function public.rim_claim_login_notification_campaigns() to authenticated;

-- One-time New Year invitation. The per-user delivery ledger guarantees a single
-- popup for each account even when the user signs in on multiple devices.
insert into public.rim_admin_notification_campaigns
  (title,body,design,delivery_mode,starts_at,repeat_interval_minutes,max_deliveries,is_active)
select
  '🎄 Новогоднее оформление уже в РИМе!',
  'Почувствуйте атмосферу праздника: зимняя палитра, мерцающие огни, снег, праздничные реакции и новогодние украшения. Откройте настройки оформления и выберите тему «Новогодняя». Пусть РИМ встретит Новый год вместе с вами! ✨',
  'aurora',
  'popup',
  now(),
  0,
  1,
  true
where not exists (
  select 1 from public.rim_admin_notification_campaigns
  where title = '🎄 Новогоднее оформление уже в РИМе!'
);
