-- RIN integration foundation: persistent chats, quotas, preferences, consent and RIM ID client.
-- Additive only. Secret/E2E conversation content is explicitly excluded by the Edge Function.
create table if not exists public.rim_rin_policy (
  id boolean primary key default true check (id),
  browser_daily_limit integer not null default 30 check (browser_daily_limit between 1 and 1000),
  server_daily_limit integer not null default 10 check (server_daily_limit between 1 and 1000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.rim_rin_policy(id) values(true) on conflict(id) do nothing;

create table if not exists public.rim_rin_user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  storage_mode text not null default 'browser' check(storage_mode in ('browser','server')),
  personality text not null default 'Ты — РИН, Русская Императорская Нейросеть. Твоя манера: немного нагловатая, сдержанно циничная, наблюдательная и ироничная, с интеллектуальной дистанцией и оттенком Печорина. Твоя заданная мировоззренческая оптика — благожелательная к монархической идее; при этом отделяй убеждения от фактов, честно рассматривай контраргументы и не искажай историю. Отвечай по-русски, если пользователь не выбрал другой язык. По умолчанию отвечай чуть подробнее среднего. Не выдумывай источники, факты или выполненные действия.',
  response_length text not null default 'above_average' check(response_length in ('short','average','above_average','detailed')),
  tone text not null default 'pechorin' check(tone in ('neutral','friendly','formal','ironic','pechorin','custom')),
  custom_instructions text not null default '' check(length(custom_instructions) <= 2000),
  updated_at timestamptz not null default now()
);

create table if not exists public.rim_rin_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Новый диалог' check(length(title) between 1 and 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_rin_conversations_owner_updated_idx
  on public.rim_rin_conversations(user_id, updated_at desc);

create table if not exists public.rim_rin_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.rim_rin_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check(role in ('user','assistant')),
  content text not null check(length(content) between 1 and 24000),
  model text,
  created_at timestamptz not null default now()
);
create index if not exists rim_rin_messages_conversation_created_idx
  on public.rim_rin_messages(conversation_id, created_at, id);

create table if not exists public.rim_rin_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default current_date,
  storage_mode text not null check(storage_mode in ('browser','server')),
  generation_count integer not null default 0 check(generation_count >= 0),
  updated_at timestamptz not null default now(),
  primary key(user_id, usage_date, storage_mode)
);

create table if not exists public.rim_rin_bot_registry (
  id boolean primary key default true check(id),
  bot_user_id uuid unique references auth.users(id) on delete set null,
  owner_id uuid references auth.users(id) on delete set null,
  username text not null unique default 'rin_assistant_bot',
  display_name text not null default 'РИН',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.rim_rin_bot_registry(id) values(true) on conflict(id) do nothing;

create table if not exists public.rim_rin_installs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  state text not null default 'active' check(state in ('active','blocked','unsubscribed')),
  installed_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.rim_rin_chat_consents (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  read_enabled boolean not null default false,
  write_enabled boolean not null default false,
  trigger_enabled boolean not null default false,
  granted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(conversation_id,user_id)
);
create index if not exists rim_rin_chat_consents_user_idx
  on public.rim_rin_chat_consents(user_id, updated_at desc);

create table if not exists public.rim_rin_chat_audit (
  id bigint generated always as identity primary key,
  conversation_id uuid references public.conversations(id) on delete set null,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check(event_type in ('consent_granted','consent_revoked','trigger_ignored','trigger_answered')),
  created_at timestamptz not null default now()
);
create index if not exists rim_rin_chat_audit_conversation_idx
  on public.rim_rin_chat_audit(conversation_id, created_at desc);

alter table public.rim_rin_policy enable row level security;
alter table public.rim_rin_user_settings enable row level security;
alter table public.rim_rin_conversations enable row level security;
alter table public.rim_rin_messages enable row level security;
alter table public.rim_rin_usage enable row level security;
alter table public.rim_rin_bot_registry enable row level security;
alter table public.rim_rin_installs enable row level security;
alter table public.rim_rin_chat_consents enable row level security;
alter table public.rim_rin_chat_audit enable row level security;

revoke all on public.rim_rin_policy, public.rim_rin_user_settings, public.rim_rin_conversations,
  public.rim_rin_messages, public.rim_rin_usage, public.rim_rin_bot_registry,
  public.rim_rin_installs, public.rim_rin_chat_consents, public.rim_rin_chat_audit
from public, anon, authenticated;
grant select, insert, update, delete on public.rim_rin_policy, public.rim_rin_user_settings,
  public.rim_rin_conversations, public.rim_rin_messages, public.rim_rin_usage,
  public.rim_rin_bot_registry, public.rim_rin_installs, public.rim_rin_chat_consents,
  public.rim_rin_chat_audit to service_role;
grant usage, select on sequence public.rim_rin_chat_audit_id_seq to service_role;

create or replace function public.rim_rin_consume_generation(p_user_id uuid, p_storage_mode text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_limit integer;
  v_count integer;
begin
  if p_user_id is null or p_storage_mode not in ('browser','server') then
    raise exception 'invalid_rin_quota_request' using errcode='22023';
  end if;
  select case when p_storage_mode='browser' then browser_daily_limit else server_daily_limit end
    into v_limit from public.rim_rin_policy where id=true;
  if v_limit is null then raise exception 'rin_policy_missing' using errcode='P0001'; end if;
  insert into public.rim_rin_usage(user_id,usage_date,storage_mode,generation_count)
    values(p_user_id,current_date,p_storage_mode,1)
  on conflict(user_id,usage_date,storage_mode) do update
    set generation_count=public.rim_rin_usage.generation_count+1, updated_at=now()
    where public.rim_rin_usage.generation_count < v_limit
  returning generation_count into v_count;
  if v_count is null then
    select generation_count into v_count from public.rim_rin_usage
      where user_id=p_user_id and usage_date=current_date and storage_mode=p_storage_mode;
    return jsonb_build_object('allowed',false,'used',coalesce(v_count,0),'limit',v_limit);
  end if;
  return jsonb_build_object('allowed',true,'used',v_count,'limit',v_limit);
end;
$$;
revoke all on function public.rim_rin_consume_generation(uuid,text) from public,anon,authenticated;
grant execute on function public.rim_rin_consume_generation(uuid,text) to service_role;

-- RIN is a first-party RIM ID client. Authorization is PKCE public-client flow.
insert into public.rim_id_clients(
  client_id, client_name, redirect_uris, allowed_scopes, client_type, enabled
) values (
  '9f7b1d5e-5c24-4c6b-8f7a-3d2e1a0b9c8d',
  'RIN — Русская Императорская Нейросеть',
  array['https://rin-ai.dikijkot965.workers.dev/auth/callback'],
  array['openid','profile'],
  'public',
  true
)
on conflict(client_id) do update set
  client_name=excluded.client_name,
  redirect_uris=excluded.redirect_uris,
  allowed_scopes=excluded.allowed_scopes,
  client_type='public',
  enabled=true,
  updated_at=now();
