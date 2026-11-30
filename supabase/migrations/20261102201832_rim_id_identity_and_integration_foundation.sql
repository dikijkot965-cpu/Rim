-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create extension if not exists pgcrypto;

create table if not exists public.rim_id_clients (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique,
  client_secret_hash text,
  client_name text not null,
  redirect_uris text[] not null default '{}',
  allowed_scopes text[] not null default array['openid','profile','messenger.read','messenger.write'],
  client_type text not null default 'public' check (client_type in ('public','confidential')),
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_id_clients_enabled_idx on public.rim_id_clients(enabled);

create table if not exists public.rim_id_authorization_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  client_id text not null references public.rim_id_clients(client_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  redirect_uri text not null,
  scopes text[] not null default '{}',
  code_challenge text not null,
  code_challenge_method text not null default 'S256' check (code_challenge_method='S256'),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists rim_id_codes_expiry_idx on public.rim_id_authorization_codes(expires_at);

create table if not exists public.rim_id_access_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  client_id text not null references public.rim_id_clients(client_id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  scopes text[] not null default '{}',
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists rim_id_tokens_user_idx on public.rim_id_access_tokens(user_id);
create index if not exists rim_id_tokens_expiry_idx on public.rim_id_access_tokens(expires_at);

create table if not exists public.rim_external_integrations (
  id uuid primary key default gen_random_uuid(),
  client_id text not null unique references public.rim_id_clients(client_id) on delete cascade,
  display_name text not null,
  status text not null default 'active' check (status in ('active','paused','revoked')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rim_id_clients enable row level security;
alter table public.rim_id_authorization_codes enable row level security;
alter table public.rim_id_access_tokens enable row level security;
alter table public.rim_external_integrations enable row level security;

drop policy if exists rim_id_clients_admin_read on public.rim_id_clients;
create policy rim_id_clients_admin_read on public.rim_id_clients for select to authenticated
using (exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='superadmin'));

drop policy if exists rim_external_integrations_admin_read on public.rim_external_integrations;
create policy rim_external_integrations_admin_read on public.rim_external_integrations for select to authenticated
using (exists (select 1 from public.app_user_roles r where r.user_id=(select auth.uid()) and r.role='superadmin'));

-- Authorization codes and access tokens are server-only: no browser policies are created.
