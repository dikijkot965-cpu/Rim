-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

-- Iteration 175: owner-triggered read-only system diagnostics. E2E is intentionally excluded.
create table if not exists public.rim_system_diagnostics_runs (
  id uuid primary key default gen_random_uuid(),
  initiated_by uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('ok','warning','error')),
  summary jsonb not null default '{}'::jsonb,
  checks jsonb not null default '[]'::jsonb,
  duration_ms integer not null default 0 check (duration_ms >= 0),
  created_at timestamptz not null default now()
);
create index if not exists rim_system_diagnostics_runs_recent_idx
  on public.rim_system_diagnostics_runs(created_at desc);
alter table public.rim_system_diagnostics_runs enable row level security;
revoke all on public.rim_system_diagnostics_runs from public, anon, authenticated;
grant all on public.rim_system_diagnostics_runs to service_role;
comment on table public.rim_system_diagnostics_runs is
  'Owner-only read-only RIM diagnostics. Excludes message bodies, credentials, keys, and E2E protocol state.';
