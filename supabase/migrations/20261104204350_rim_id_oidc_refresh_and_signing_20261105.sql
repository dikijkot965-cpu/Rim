-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

alter table public.rim_id_authorization_codes add column if not exists nonce text;
create table if not exists public.rim_id_refresh_tokens(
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
create index if not exists rim_id_refresh_tokens_user_idx on public.rim_id_refresh_tokens(user_id,created_at desc);
create index if not exists rim_id_refresh_tokens_client_idx on public.rim_id_refresh_tokens(client_id,expires_at);
alter table public.rim_id_refresh_tokens enable row level security;
create table if not exists public.rim_id_signing_keys(
 id text primary key check(id='primary'),
 kid text not null unique,
 private_jwk jsonb not null,
 public_jwk jsonb not null,
 created_at timestamptz not null default now(),
 rotated_at timestamptz
);
alter table public.rim_id_signing_keys enable row level security;
revoke all on public.rim_id_refresh_tokens from anon,authenticated;
revoke all on public.rim_id_signing_keys from anon,authenticated;
notify pgrst,'reload schema';
