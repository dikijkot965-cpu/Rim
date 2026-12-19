-- Bidirectional RIM ↔ Telegram channel mirroring with an idempotent outbound ledger.
alter table public.rim_telegram_channel_bridges
  add column if not exists sync_rim_to_telegram boolean not null default true;

create table if not exists public.rim_telegram_bridge_outbound_deliveries (
  id uuid primary key default gen_random_uuid(),
  bridge_id uuid not null references public.rim_telegram_channel_bridges(id) on delete cascade,
  rim_post_id uuid not null references public.channel_posts(id) on delete cascade,
  telegram_message_id bigint,
  status text not null default 'pending',
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rim_telegram_bridge_outbound_status check (status in ('pending','sent','failed')),
  constraint rim_telegram_bridge_outbound_error_length check (last_error is null or char_length(last_error) <= 1000)
);
create unique index if not exists rim_telegram_bridge_outbound_unique
  on public.rim_telegram_bridge_outbound_deliveries(bridge_id, rim_post_id);
create index if not exists rim_telegram_bridge_outbound_status_idx
  on public.rim_telegram_bridge_outbound_deliveries(status, updated_at);

alter table public.rim_telegram_bridge_outbound_deliveries enable row level security;
revoke all on public.rim_telegram_bridge_outbound_deliveries from public, anon, authenticated;
grant all on public.rim_telegram_bridge_outbound_deliveries to service_role;

create or replace function public.rim_telegram_bridge_claim_outbound(
  p_bridge_id uuid,
  p_rim_post_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_inserted integer := 0;
  v_status text;
  v_updated_at timestamptz;
begin
  if p_bridge_id is null or p_rim_post_id is null then
    raise exception 'invalid_telegram_outbound_claim' using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.rim_telegram_channel_bridges b
    join public.channel_posts p on p.id = p_rim_post_id and p.channel_id = b.rim_channel_id
    join public.channels c on c.id = b.rim_channel_id and c.owner_id = b.owner_id and c.e2e_mode = 'off'
    where b.id = p_bridge_id
      and b.is_active = true
      and b.sync_rim_to_telegram = true
  ) then
    raise exception 'telegram_bridge_post_scope_invalid' using errcode = '42501';
  end if;

  insert into public.rim_telegram_bridge_outbound_deliveries(bridge_id, rim_post_id, status)
  values (p_bridge_id, p_rim_post_id, 'pending')
  on conflict (bridge_id, rim_post_id) do nothing;
  get diagnostics v_inserted = row_count;

  select status, updated_at into v_status, v_updated_at
  from public.rim_telegram_bridge_outbound_deliveries
  where bridge_id = p_bridge_id and rim_post_id = p_rim_post_id
  for update;

  if v_inserted = 1 then
    return true;
  end if;
  if v_status = 'failed' or (v_status = 'pending' and v_updated_at < now() - interval '2 minutes') then
    update public.rim_telegram_bridge_outbound_deliveries
    set status = 'pending', attempts = attempts + 1, last_error = null, updated_at = now()
    where bridge_id = p_bridge_id and rim_post_id = p_rim_post_id;
    return true;
  end if;
  return false;
end;
$$;

create or replace function public.rim_telegram_bridge_finish_outbound(
  p_bridge_id uuid,
  p_rim_post_id uuid,
  p_success boolean,
  p_telegram_message_id bigint default null,
  p_error text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if p_bridge_id is null or p_rim_post_id is null or p_success is null
     or (p_success and (p_telegram_message_id is null or p_telegram_message_id <= 0))
     or (not p_success and p_telegram_message_id is not null and p_telegram_message_id <= 0)
     or (p_error is not null and char_length(p_error) > 1000) then
    raise exception 'invalid_telegram_outbound_result' using errcode = '22023';
  end if;

  update public.rim_telegram_bridge_outbound_deliveries
  set status = case when p_success then 'sent' else 'failed' end,
      telegram_message_id = case when p_success then p_telegram_message_id else telegram_message_id end,
      last_error = case when p_success then null else coalesce(p_error, 'delivery_failed') end,
      updated_at = now()
  where bridge_id = p_bridge_id and rim_post_id = p_rim_post_id and status = 'pending';
  return found;
end;
$$;

revoke all on function public.rim_telegram_bridge_claim_outbound(uuid,uuid) from public, anon, authenticated;
revoke all on function public.rim_telegram_bridge_finish_outbound(uuid,uuid,boolean,bigint,text) from public, anon, authenticated;
grant execute on function public.rim_telegram_bridge_claim_outbound(uuid,uuid) to service_role;
grant execute on function public.rim_telegram_bridge_finish_outbound(uuid,uuid,boolean,bigint,text) to service_role;
