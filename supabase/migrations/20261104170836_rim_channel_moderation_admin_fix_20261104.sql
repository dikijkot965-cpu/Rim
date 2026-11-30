-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

-- RIM channel membership, moderation and admin RPC result-type repair.
create table if not exists public.channel_member_moderation (
 channel_id uuid not null references public.channels(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 action text not null check (action in ('ban','mute')),
 reason text, expires_at timestamptz,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key(channel_id,user_id)
);
alter table public.channel_member_moderation enable row level security;
revoke all on public.channel_member_moderation from anon, authenticated;

create or replace function public.rim_admin_list_users(p_limit integer default 100,p_offset integer default 0)
returns table(user_id uuid,email text,username text,display_name text,created_at timestamptz,last_sign_in_at timestamptz,last_seen_at timestamptz,role text)
language plpgsql stable security definer set search_path=''
as $$
begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 return query select u.id::uuid,u.email::text,p.username::text,p.display_name::text,u.created_at::timestamptz,u.last_sign_in_at::timestamptz,p.last_seen_at::timestamptz,coalesce(r.role,'user')::text
 from auth.users u left join public.profiles p on p.id=u.id left join public.app_user_roles r on r.user_id=u.id
 order by u.created_at desc limit greatest(1,least(coalesce(p_limit,100),250)) offset greatest(coalesce(p_offset,0),0);
end; $$;

create or replace function public.rim_channel_join(p_channel_id uuid) returns void
language plpgsql security definer set search_path=''
as $$
declare v_public boolean; v_owner uuid;
begin
 if auth.uid() is null then raise exception 'Необходима авторизация'; end if;
 select is_public,owner_id into v_public,v_owner from public.channels where id=p_channel_id;
 if v_owner is null then raise exception 'Канал не найден'; end if;
 if not coalesce(v_public,false) and v_owner<>auth.uid() then raise exception 'Канал закрытый: требуется приглашение'; end if;
 if exists(select 1 from public.channel_member_moderation m where m.channel_id=p_channel_id and m.user_id=auth.uid() and m.action='ban' and (m.expires_at is null or m.expires_at>now())) then raise exception 'Доступ к каналу ограничен администрацией'; end if;
 insert into public.channel_members(channel_id,user_id,role) values(p_channel_id,auth.uid(),'subscriber') on conflict(channel_id,user_id) do nothing;
end; $$;

create or replace function public.rim_channel_leave(p_channel_id uuid) returns void
language plpgsql security definer set search_path=''
as $$
begin
 if auth.uid() is null then raise exception 'Необходима авторизация'; end if;
 if exists(select 1 from public.channels c where c.id=p_channel_id and c.owner_id=auth.uid()) then raise exception 'Владелец канала не может отписаться, пока не передаст владение'; end if;
 delete from public.channel_members where channel_id=p_channel_id and user_id=auth.uid();
end; $$;

create or replace function public.rim_channel_moderate_member(p_channel_id uuid,p_user_id uuid,p_action text,p_reason text default null,p_duration_hours integer default null)
returns void language plpgsql security definer set search_path=''
as $$
declare v_owner uuid; v_role text; v_expires timestamptz;
begin
 if auth.uid() is null then raise exception 'Необходима авторизация'; end if;
 select owner_id into v_owner from public.channels where id=p_channel_id;
 if v_owner is null then raise exception 'Канал не найден'; end if;
 select role into v_role from public.channel_members where channel_id=p_channel_id and user_id=auth.uid();
 if v_owner<>auth.uid() and coalesce(v_role,'') not in ('admin','moderator') and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Недостаточно прав: требуется администратор канала'; end if;
 if p_user_id=v_owner then raise exception 'Нельзя применять модерацию к владельцу канала'; end if;
 if p_action not in ('ban','mute','kick','unban','unmute') then raise exception 'Неизвестное действие модерации'; end if;
 if p_action in ('ban','mute') then
  if p_action='mute' then if p_duration_hours is null or p_duration_hours<1 or p_duration_hours>8760 then raise exception 'Срок мута должен быть от 1 часа до 365 дней'; end if; v_expires:=now()+make_interval(hours=>p_duration_hours); else v_expires:=null; end if;
  insert into public.channel_member_moderation(channel_id,user_id,action,reason,expires_at,created_by,updated_at) values(p_channel_id,p_user_id,p_action,left(coalesce(p_reason,''),500),v_expires,auth.uid(),now())
  on conflict(channel_id,user_id) do update set action=excluded.action,reason=excluded.reason,expires_at=excluded.expires_at,created_by=excluded.created_by,updated_at=now();
  if p_action='ban' then delete from public.channel_members where channel_id=p_channel_id and user_id=p_user_id; end if;
 elsif p_action='kick' then delete from public.channel_members where channel_id=p_channel_id and user_id=p_user_id;
 elsif p_action='unban' then delete from public.channel_member_moderation where channel_id=p_channel_id and user_id=p_user_id and action='ban';
 elsif p_action='unmute' then delete from public.channel_member_moderation where channel_id=p_channel_id and user_id=p_user_id and action='mute';
 end if;
end; $$;

create or replace function public.rim_channel_moderation_status(p_channel_id uuid)
returns table(user_id uuid,action text,reason text,expires_at timestamptz,created_at timestamptz)
language plpgsql stable security definer set search_path=''
as $$
declare v_owner uuid; v_role text;
begin
 if auth.uid() is null then raise exception 'Необходима авторизация'; end if;
 select owner_id into v_owner from public.channels where id=p_channel_id;
 select role into v_role from public.channel_members where channel_id=p_channel_id and user_id=auth.uid();
 if v_owner<>auth.uid() and coalesce(v_role,'') not in ('admin','moderator') and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Недостаточно прав'; end if;
 return query select m.user_id,m.action,m.reason,m.expires_at,m.created_at from public.channel_member_moderation m where m.channel_id=p_channel_id and (m.expires_at is null or m.expires_at>now());
end; $$;

create or replace function public.rim_channel_is_muted(p_channel_id uuid,p_user_id uuid)
returns boolean language sql stable security definer set search_path=''
as $$ select exists(select 1 from public.channel_member_moderation m where m.channel_id=p_channel_id and m.user_id=p_user_id and m.action='mute' and m.expires_at>now()); $$;

create or replace function public.rim_guard_channel_comment_mute()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if public.rim_channel_is_muted(new.channel_id,new.author_id) then raise exception 'Вы временно ограничены в комментариях этого канала'; end if;
 return new;
end; $$;
drop trigger if exists rim_channel_comment_mute_guard on public.channel_post_comments;
create trigger rim_channel_comment_mute_guard before insert on public.channel_post_comments for each row execute function public.rim_guard_channel_comment_mute();

revoke all on function public.rim_admin_list_users(integer,integer) from public,anon;
revoke all on function public.rim_channel_join(uuid) from public,anon;
revoke all on function public.rim_channel_leave(uuid) from public,anon;
revoke all on function public.rim_channel_moderate_member(uuid,uuid,text,text,integer) from public,anon;
revoke all on function public.rim_channel_moderation_status(uuid) from public,anon;
revoke all on function public.rim_channel_is_muted(uuid,uuid) from public,anon,authenticated;
revoke all on function public.rim_guard_channel_comment_mute() from public,anon,authenticated;
grant execute on function public.rim_admin_list_users(integer,integer) to authenticated;
grant execute on function public.rim_channel_join(uuid) to authenticated;
grant execute on function public.rim_channel_leave(uuid) to authenticated;
grant execute on function public.rim_channel_moderate_member(uuid,uuid,text,text,integer) to authenticated;
grant execute on function public.rim_channel_moderation_status(uuid) to authenticated;
notify pgrst,'reload schema';
