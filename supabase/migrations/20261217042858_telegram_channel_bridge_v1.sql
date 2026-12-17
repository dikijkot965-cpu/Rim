-- Telegram channel mirroring: owner-scoped configuration and idempotent delivery ledger.
create table if not exists public.rim_telegram_channel_bridges (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  telegram_chat_id bigint not null,
  telegram_username text,
  telegram_title text not null default '',
  rim_channel_id uuid not null references public.channels(id) on delete cascade,
  is_active boolean not null default true,
  sync_edits boolean not null default true,
  include_source_link boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rim_telegram_bridge_chat_nonzero check (telegram_chat_id <> 0),
  constraint rim_telegram_bridge_username_format check (
    telegram_username is null or telegram_username ~ '^[A-Za-z0-9_]{5,32}$'
  ),
  constraint rim_telegram_bridge_title_length check (char_length(telegram_title) <= 255)
);
create unique index if not exists rim_telegram_bridge_source_target_unique
  on public.rim_telegram_channel_bridges(telegram_chat_id, rim_channel_id);
create index if not exists rim_telegram_bridge_owner_active_idx
  on public.rim_telegram_channel_bridges(owner_id, is_active, created_at desc);

create table if not exists public.rim_telegram_bridge_deliveries (
  id uuid primary key default gen_random_uuid(),
  bridge_id uuid not null references public.rim_telegram_channel_bridges(id) on delete cascade,
  telegram_message_id bigint not null,
  telegram_media_group_id text,
  rim_post_id uuid references public.channel_posts(id) on delete set null,
  status text not null default 'pending',
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rim_telegram_bridge_delivery_status check (status in ('pending','published','failed')),
  constraint rim_telegram_bridge_message_positive check (telegram_message_id > 0),
  constraint rim_telegram_bridge_error_length check (last_error is null or char_length(last_error) <= 1000)
);
create unique index if not exists rim_telegram_bridge_delivery_unique
  on public.rim_telegram_bridge_deliveries(bridge_id, telegram_message_id);
create index if not exists rim_telegram_bridge_delivery_post_idx
  on public.rim_telegram_bridge_deliveries(rim_post_id) where rim_post_id is not null;

alter table public.rim_telegram_channel_bridges enable row level security;
alter table public.rim_telegram_bridge_deliveries enable row level security;
revoke all on public.rim_telegram_channel_bridges, public.rim_telegram_bridge_deliveries from public, anon, authenticated;
grant all on public.rim_telegram_channel_bridges, public.rim_telegram_bridge_deliveries to service_role;

comment on table public.rim_telegram_channel_bridges is
  'Owner-scoped Telegram channel to RIM channel mirror configuration. Service-role access only; management is mediated by the authenticated Edge Function.';
comment on table public.rim_telegram_bridge_deliveries is
  'Idempotency and delivery state for Telegram channel post mirroring.';
