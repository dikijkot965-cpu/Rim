create table if not exists public.channel_admin_action_log (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 80),
  target_type text not null default '' check (char_length(target_type) <= 40),
  target_id text not null default '' check (char_length(target_id) <= 160),
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 8192),
  created_at timestamptz not null default now()
);
create index if not exists channel_admin_action_log_channel_created_idx on public.channel_admin_action_log (channel_id, created_at desc, id desc);
create index if not exists channel_admin_action_log_actor_created_idx on public.channel_admin_action_log (actor_id, created_at desc) where actor_id is not null;
alter table public.channel_admin_action_log enable row level security;
drop policy if exists channel_admin_action_log_manager_read on public.channel_admin_action_log;
create policy channel_admin_action_log_manager_read on public.channel_admin_action_log for select to authenticated using (public.app_can_manage_channel(channel_id));
drop policy if exists channel_admin_action_log_actor_insert on public.channel_admin_action_log;
create policy channel_admin_action_log_actor_insert on public.channel_admin_action_log for insert to authenticated with check (actor_id = (select auth.uid()) and public.app_can_manage_channel(channel_id));
revoke all on public.channel_admin_action_log from anon;
revoke update, delete, truncate, references, trigger on public.channel_admin_action_log from authenticated;
grant select, insert on public.channel_admin_action_log to authenticated;
grant all on public.channel_admin_action_log to service_role;
