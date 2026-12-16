-- Staged migration: apply only after the production schema/ledger has been reconciled.
-- RIN message revisions are immutable snapshots. Only the server-side service role
-- can read or mutate this table; clients must go through the authenticated Edge Function.
create table if not exists public.rim_rin_message_versions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.rim_rin_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  version_no integer not null check (version_no > 0),
  content text not null,
  created_at timestamptz not null default now(),
  constraint rim_rin_message_versions_message_version_key unique (message_id, version_no)
);

create index if not exists rim_rin_message_versions_owner_message_idx
  on public.rim_rin_message_versions (user_id, message_id, version_no);

alter table public.rim_rin_message_versions enable row level security;
revoke all on table public.rim_rin_message_versions from public, anon, authenticated;
grant select, insert, update, delete on table public.rim_rin_message_versions to service_role;
