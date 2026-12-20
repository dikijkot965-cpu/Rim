\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
end $$;

create schema if not exists auth;
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create table auth.users (id uuid primary key);
create table public.channels (id uuid primary key, owner_id uuid not null, is_public boolean not null default true);
create table public.channel_members (
  channel_id uuid not null references public.channels(id),
  user_id uuid not null references auth.users(id),
  role text not null,
  primary key(channel_id,user_id)
);
create table public.channel_posts (
  id uuid primary key,
  channel_id uuid not null references public.channels(id)
);
create table public.channel_reactions (
  post_id uuid not null references public.channel_posts(id),
  user_id uuid not null references auth.users(id),
  emoji text not null,
  primary key(post_id,user_id,emoji)
);
create table public.app_user_roles (user_id uuid not null, role text not null);
create table public.channel_admin_action_log (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id),
  actor_id uuid references auth.users(id),
  action text not null,
  target_type text not null default '',
  target_id text not null default '',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.app_can_manage_channel(p_channel_id uuid)
returns boolean language sql stable security definer set search_path=''
as $fn$
  select exists(select 1 from public.channels c where c.id=p_channel_id and c.owner_id=auth.uid())
    or exists(select 1 from public.channel_members cm where cm.channel_id=p_channel_id and cm.user_id=auth.uid() and cm.role in ('admin','moderator'))
$fn$;

create or replace function public.app_can_view_channel(p_channel_id uuid)
returns boolean language sql stable security definer set search_path=''
as $fn$
  select exists(select 1 from public.channels c where c.id=p_channel_id and (
    c.is_public or c.owner_id=auth.uid()
    or exists(select 1 from public.channel_members cm where cm.channel_id=p_channel_id and cm.user_id=auth.uid())
  ))
$fn$;

grant usage on schema public,auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant insert,select on public.channel_reactions to authenticated;

insert into auth.users(id) values
 ('00000000-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000003');
insert into public.channels(id,owner_id)
 values('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
insert into public.channel_members(channel_id,user_id,role)
 values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','admin'),
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','subscriber');
insert into public.channel_posts(id,channel_id)
 values('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001');

\ir ../../supabase/migrations/20261220153000_rim_telegram_channel_publication_controls.sql

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
set role authenticated;
select public.rim_channel_update_telegram_settings(
 '10000000-0000-0000-0000-000000000001', true, true, 'limited', array['🔥','👍']
);
do $$
begin
  if not exists(select 1 from public.channel_telegram_settings
    where channel_id='10000000-0000-0000-0000-000000000001'
      and protect_content and show_author_signatures and reaction_mode='limited'
      and allowed_reactions @> array['🔥','👍']) then
    raise exception 'owner_settings_not_persisted';
  end if;
end $$;
insert into public.channel_reactions(post_id,user_id,emoji)
 values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','🔥');
do $$
begin
  begin
    insert into public.channel_reactions(post_id,user_id,emoji)
      values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','💣');
    raise exception 'expected_reaction_rejection';
  exception when others then
    if sqlerrm='expected_reaction_rejection' then raise; end if;
    if sqlerrm not like '%channel_reaction_not_allowed%' then raise; end if;
  end;
end $$;

select public.rim_channel_update_telegram_settings(
 '10000000-0000-0000-0000-000000000001', false, false, 'none', array['🔥']
);
do $$
begin
  begin
    insert into public.channel_reactions(post_id,user_id,emoji)
      values('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','👍');
    raise exception 'expected_reaction_disabled';
  exception when others then
    if sqlerrm='expected_reaction_disabled' then raise; end if;
    if sqlerrm not like '%channel_reactions_disabled%' then raise; end if;
  end;
end $;

-- Calling the RPC with omitted optional arguments must retain the documented defaults.
select public.rim_channel_update_telegram_settings('10000000-0000-0000-0000-000000000001');
do $
begin
  if not exists(select 1 from public.channel_telegram_settings
    where channel_id='10000000-0000-0000-0000-000000000001'
      and protect_content=false and show_author_signatures=true
      and reaction_mode='all' and allowed_reactions @> array['👍','❤️','🔥','👏','🎉']) then
    raise exception 'publication_settings_rpc_defaults_not_preserved';
  end if;
end $;
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
set role authenticated;
select public.rim_channel_update_telegram_settings(
 '10000000-0000-0000-0000-000000000001', false, false, 'all', array['👍']
);
reset role;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
set role authenticated;
do $$
begin
  begin
    perform public.rim_channel_update_telegram_settings(
      '10000000-0000-0000-0000-000000000001', true, false, 'all', array['👍']
    );
    raise exception 'expected_channel_admin_rejection';
  exception when others then
    if sqlerrm='expected_channel_admin_rejection' then raise; end if;
    if sqlerrm not like '%channel_admin_permission_required%' then raise; end if;
  end;
end $$;
reset role;

do $$
begin
  if (select count(*) from public.channel_admin_action_log where action='telegram_settings_updated') <> 4 then
    raise exception 'admin_action_log_not_recorded';
  end if;
  if not exists(select 1 from public.channel_admin_action_log
    where action='telegram_settings_updated'
      and details->>'show_author_signatures'='true') then
    raise exception 'audit_log_signature_default_mismatch';
  end if;
  if has_function_privilege('anon','public.rim_channel_update_telegram_settings(uuid,boolean,boolean,text,text[])','EXECUTE') then
    raise exception 'anonymous_role_must_not_execute_settings_rpc';
  end if;
end $$;

select 'channel_telegram_publication_settings_ok' as result;
