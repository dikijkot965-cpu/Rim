-- Telegram-compatible channel publication controls for RIM.
-- All writes are server-authorized; clients cannot mutate settings directly.
create table if not exists public.channel_telegram_settings (
  channel_id uuid primary key references public.channels(id) on delete cascade,
  protect_content boolean not null default false,
  show_author_signatures boolean not null default false,
  reaction_mode text not null default 'all' check (reaction_mode in ('all','limited','none')),
  allowed_reactions text[] not null default array['👍','❤️','🔥','👏','🎉']::text[],
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint channel_telegram_settings_reactions_count check (cardinality(allowed_reactions) between 1 and 20)
);
alter table public.channel_telegram_settings enable row level security;
drop policy if exists channel_telegram_settings_manager_read on public.channel_telegram_settings;
create policy channel_telegram_settings_manager_read on public.channel_telegram_settings
  for select to authenticated using (public.app_can_manage_channel(channel_id));
revoke all on public.channel_telegram_settings from anon, authenticated;
grant select on public.channel_telegram_settings to authenticated;

create or replace function public.rim_channel_get_telegram_settings(p_channel_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare v_owner uuid; v_result jsonb;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  select owner_id into v_owner from public.channels where id=p_channel_id;
  if v_owner is null then raise exception 'channel_not_found'; end if;
  if v_owner<>auth.uid()
    and not exists(select 1 from public.channel_members cm where cm.channel_id=p_channel_id and cm.user_id=auth.uid() and cm.role='admin')
    and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
    raise exception 'channel_admin_permission_required';
  end if;
  select jsonb_build_object(
    'protect_content',s.protect_content,
    'show_author_signatures',s.show_author_signatures,
    'reaction_mode',s.reaction_mode,
    'allowed_reactions',s.allowed_reactions,
    'updated_at',s.updated_at
  ) into v_result
  from public.channel_telegram_settings s where s.channel_id=p_channel_id;
  return coalesce(v_result,jsonb_build_object(
    'protect_content',false,
    'show_author_signatures',false,
    'reaction_mode','all',
    'allowed_reactions',array['👍','❤️','🔥','👏','🎉']::text[]
  ));
end $$;

create or replace function public.rim_channel_update_telegram_settings(
  p_channel_id uuid,
  p_protect_content boolean default false,
  p_show_author_signatures boolean default false,
  p_reaction_mode text default 'all',
  p_allowed_reactions text[] default array['👍','❤️','🔥','👏','🎉']::text[]
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_owner uuid; v_reactions text[]; v_result jsonb;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  select owner_id into v_owner from public.channels where id=p_channel_id;
  if v_owner is null then raise exception 'channel_not_found'; end if;
  if v_owner<>auth.uid()
    and not exists(select 1 from public.channel_members cm where cm.channel_id=p_channel_id and cm.user_id=auth.uid() and cm.role='admin')
    and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
    raise exception 'channel_admin_permission_required';
  end if;
  if p_reaction_mode not in ('all','limited','none') then raise exception 'invalid_reaction_mode'; end if;
  select coalesce(array_agg(distinct btrim(x)),array[]::text[]) into v_reactions
    from unnest(coalesce(p_allowed_reactions,array[]::text[])) x
    where btrim(x)<>'' and char_length(btrim(x))<=16;
  if cardinality(v_reactions)>20 then raise exception 'too_many_allowed_reactions'; end if;
  if p_reaction_mode='limited' and cardinality(v_reactions)=0 then raise exception 'limited_reactions_require_at_least_one'; end if;
  if cardinality(v_reactions)=0 then v_reactions:=array['👍','❤️','🔥','👏','🎉']::text[]; end if;
  insert into public.channel_telegram_settings(
    channel_id,protect_content,show_author_signatures,reaction_mode,allowed_reactions,updated_by,updated_at
  ) values(
    p_channel_id,coalesce(p_protect_content,false),coalesce(p_show_author_signatures,false),
    p_reaction_mode,v_reactions,auth.uid(),now()
  )
  on conflict(channel_id) do update set
    protect_content=excluded.protect_content,
    show_author_signatures=excluded.show_author_signatures,
    reaction_mode=excluded.reaction_mode,
    allowed_reactions=excluded.allowed_reactions,
    updated_by=excluded.updated_by,
    updated_at=now();
  insert into public.channel_admin_action_log(channel_id,actor_id,action,target_type,target_id,details)
  values(p_channel_id,auth.uid(),'telegram_settings_updated','channel',p_channel_id::text,
    jsonb_build_object('protect_content',coalesce(p_protect_content,false),
      'show_author_signatures',coalesce(p_show_author_signatures,false),
      'reaction_mode',p_reaction_mode,'allowed_reactions',v_reactions));
  select jsonb_build_object(
    'protect_content',s.protect_content,
    'show_author_signatures',s.show_author_signatures,
    'reaction_mode',s.reaction_mode,
    'allowed_reactions',s.allowed_reactions,
    'updated_at',s.updated_at
  ) into v_result from public.channel_telegram_settings s where s.channel_id=p_channel_id;
  return v_result;
end $$;

create or replace function public.rim_guard_channel_reaction_settings()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_channel_id uuid; v_mode text; v_allowed text[];
begin
  select channel_id into v_channel_id from public.channel_posts where id=new.post_id;
  if v_channel_id is null then raise exception 'channel_post_not_found'; end if;
  select reaction_mode,allowed_reactions into v_mode,v_allowed
    from public.channel_telegram_settings where channel_id=v_channel_id;
  if v_mode='none' then raise exception 'channel_reactions_disabled'; end if;
  if v_mode='limited' and not (new.emoji=any(v_allowed)) then raise exception 'channel_reaction_not_allowed'; end if;
  return new;
end $$;
drop trigger if exists rim_channel_reaction_settings_guard on public.channel_reactions;
create trigger rim_channel_reaction_settings_guard
  before insert or update of emoji,post_id on public.channel_reactions
  for each row execute function public.rim_guard_channel_reaction_settings();

revoke all on function public.rim_channel_get_telegram_settings(uuid) from public,anon;
revoke all on function public.rim_channel_update_telegram_settings(uuid,boolean,boolean,text,text[]) from public,anon;
revoke all on function public.rim_guard_channel_reaction_settings() from public,anon,authenticated;
grant execute on function public.rim_channel_get_telegram_settings(uuid) to authenticated;
grant execute on function public.rim_channel_update_telegram_settings(uuid,boolean,boolean,text,text[]) to authenticated;
notify pgrst,'reload schema';
