-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create table if not exists public.channel_polls (
 id uuid primary key default gen_random_uuid(),
 channel_id uuid not null references public.channels(id) on delete cascade,
 question text not null check (char_length(question) between 3 and 500),
 options text[] not null check (cardinality(options) between 2 and 10),
 is_closed boolean not null default false,
 created_by uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(), ends_at timestamptz
);
create index if not exists channel_polls_channel_created_idx on public.channel_polls(channel_id,created_at desc);
create table if not exists public.channel_poll_votes (
 poll_id uuid not null references public.channel_polls(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 option_index integer not null check(option_index between 0 and 9),
 created_at timestamptz not null default now(),
 primary key(poll_id,user_id)
);
create index if not exists channel_poll_votes_poll_idx on public.channel_poll_votes(poll_id,option_index);
alter table public.channel_polls enable row level security;
alter table public.channel_poll_votes enable row level security;
drop policy if exists rim_channel_polls_read on public.channel_polls;
create policy rim_channel_polls_read on public.channel_polls for select to authenticated using(public.app_can_view_channel(channel_id));
drop policy if exists rim_channel_polls_insert on public.channel_polls;
create policy rim_channel_polls_insert on public.channel_polls for insert to authenticated with check(created_by=(select auth.uid()) and public.app_can_manage_channel(channel_id));
drop policy if exists rim_channel_polls_update on public.channel_polls;
create policy rim_channel_polls_update on public.channel_polls for update to authenticated using(public.app_can_manage_channel(channel_id)) with check(public.app_can_manage_channel(channel_id));
drop policy if exists rim_channel_polls_delete on public.channel_polls;
create policy rim_channel_polls_delete on public.channel_polls for delete to authenticated using(public.app_can_manage_channel(channel_id));
drop policy if exists rim_channel_poll_votes_read on public.channel_poll_votes;
create policy rim_channel_poll_votes_read on public.channel_poll_votes for select to authenticated using(exists(select 1 from public.channel_polls p where p.id=poll_id and public.app_can_view_channel(p.channel_id)));
drop policy if exists rim_channel_poll_votes_insert on public.channel_poll_votes;
create policy rim_channel_poll_votes_insert on public.channel_poll_votes for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.channel_polls p where p.id=poll_id and p.is_closed=false and (p.ends_at is null or p.ends_at>now()) and public.app_can_view_channel(p.channel_id) and option_index<cardinality(p.options)));
drop policy if exists rim_channel_poll_votes_update on public.channel_poll_votes;
create policy rim_channel_poll_votes_update on public.channel_poll_votes for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and exists(select 1 from public.channel_polls p where p.id=poll_id and p.is_closed=false and (p.ends_at is null or p.ends_at>now()) and public.app_can_view_channel(p.channel_id) and option_index<cardinality(p.options)));

create table if not exists public.app_analytics_events (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 event_type text not null check(char_length(event_type) between 1 and 80),
 metadata jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists app_analytics_events_created_idx on public.app_analytics_events(created_at desc);
create index if not exists app_analytics_events_type_created_idx on public.app_analytics_events(event_type,created_at desc);
create index if not exists app_analytics_events_user_created_idx on public.app_analytics_events(user_id,created_at desc);
alter table public.app_analytics_events enable row level security;
drop policy if exists rim_analytics_insert_own on public.app_analytics_events;
create policy rim_analytics_insert_own on public.app_analytics_events for insert to authenticated with check(user_id=(select auth.uid()));
drop policy if exists rim_analytics_read_own on public.app_analytics_events;
create policy rim_analytics_read_own on public.app_analytics_events for select to authenticated using(user_id=(select auth.uid()));

alter table public.conversations add column if not exists created_by uuid references auth.users(id) on delete set null;
alter table public.conversations add column if not exists description text not null default '';
alter table public.conversations add column if not exists is_private boolean not null default true;
alter table public.conversations add column if not exists invite_code text unique;
alter table public.conversation_members add column if not exists role text not null default 'member';
alter table public.conversation_members drop constraint if exists conversation_members_role_check;
alter table public.conversation_members add constraint conversation_members_role_check check(role in ('owner','admin','member'));
update public.conversations c set created_by=x.user_id from (select distinct on(conversation_id) conversation_id,user_id from public.conversation_members order by conversation_id,joined_at asc) x where c.id=x.conversation_id and c.type='group' and c.created_by is null;
update public.conversation_members cm set role='owner' from public.conversations c where c.id=cm.conversation_id and c.type='group' and c.created_by=cm.user_id and cm.role<>'owner';

create or replace function public.rim_group_set_creator() returns trigger language plpgsql security definer set search_path='' as $$ begin if new.type='group' and new.created_by is null then new.created_by:=auth.uid(); end if; return new; end $$;
drop trigger if exists rim_group_set_creator_trigger on public.conversations;
create trigger rim_group_set_creator_trigger before insert on public.conversations for each row execute function public.rim_group_set_creator();
create or replace function public.rim_group_assign_owner_role() returns trigger language plpgsql security definer set search_path='' as $$ declare creator uuid; begin select c.created_by into creator from public.conversations c where c.id=new.conversation_id and c.type='group'; if creator is not null and new.user_id=creator then new.role:='owner'; end if; return new; end $$;
drop trigger if exists rim_group_assign_owner_role_trigger on public.conversation_members;
create trigger rim_group_assign_owner_role_trigger before insert on public.conversation_members for each row execute function public.rim_group_assign_owner_role();
create or replace function public.rim_group_can_manage(p_conversation_id uuid) returns boolean language sql stable security definer set search_path='' as $$ select exists(select 1 from public.conversations c left join public.conversation_members m on m.conversation_id=c.id and m.user_id=auth.uid() where c.id=p_conversation_id and c.type='group' and (c.created_by=auth.uid() or m.role in ('owner','admin'))); $$;

create or replace function public.rim_group_update_settings(p_conversation_id uuid,p_title text,p_description text,p_is_private boolean default true,p_avatar_path text default null) returns jsonb language plpgsql security definer set search_path='' as $$ declare result public.conversations; begin
 if auth.uid() is null or not public.rim_group_can_manage(p_conversation_id) then raise exception 'Недостаточно прав для изменения группы'; end if;
 if char_length(trim(coalesce(p_title,''))) not between 1 and 100 then raise exception 'Название должно содержать 1–100 символов'; end if;
 update public.conversations set title=trim(p_title),description=left(coalesce(p_description,''),1000),is_private=coalesce(p_is_private,true),avatar_path=coalesce(p_avatar_path,avatar_path) where id=p_conversation_id returning * into result;
 return jsonb_build_object('id',result.id,'title',result.title,'description',result.description,'is_private',result.is_private,'avatar_path',result.avatar_path);
end $$;
create or replace function public.rim_group_add_member(p_conversation_id uuid,p_username text) returns uuid language plpgsql security definer set search_path='' as $$ declare target uuid; begin
 if auth.uid() is null or not public.rim_group_can_manage(p_conversation_id) then raise exception 'Недостаточно прав для добавления участников'; end if;
 select id into target from public.profiles where lower(username)=lower(trim(both '@' from p_username));
 if target is null then raise exception 'Пользователь не найден'; end if;
 insert into public.conversation_members(conversation_id,user_id,role) values(p_conversation_id,target,'member') on conflict(conversation_id,user_id) do nothing;
 return target;
end $$;
create or replace function public.rim_group_remove_member(p_conversation_id uuid,p_user_id uuid) returns boolean language plpgsql security definer set search_path='' as $$ declare target_role text; begin
 if auth.uid() is null or not public.rim_group_can_manage(p_conversation_id) then raise exception 'Недостаточно прав'; end if;
 select role into target_role from public.conversation_members where conversation_id=p_conversation_id and user_id=p_user_id;
 if target_role='owner' then raise exception 'Нельзя удалить владельца группы'; end if;
 delete from public.conversation_members where conversation_id=p_conversation_id and user_id=p_user_id; return found;
end $$;
create or replace function public.rim_group_set_member_role(p_conversation_id uuid,p_user_id uuid,p_role text) returns boolean language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not public.rim_group_can_manage(p_conversation_id) then raise exception 'Недостаточно прав'; end if;
 if p_role not in ('admin','member') then raise exception 'Допустимые роли: admin, member'; end if;
 if exists(select 1 from public.conversation_members where conversation_id=p_conversation_id and user_id=p_user_id and role='owner') then raise exception 'Роль владельца нельзя изменить'; end if;
 update public.conversation_members set role=p_role where conversation_id=p_conversation_id and user_id=p_user_id; return found;
end $$;
create or replace function public.rim_group_leave(p_conversation_id uuid) returns boolean language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 if exists(select 1 from public.conversations where id=p_conversation_id and created_by=auth.uid()) then raise exception 'Владелец должен передать владение перед выходом'; end if;
 delete from public.conversation_members where conversation_id=p_conversation_id and user_id=auth.uid(); return found;
end $$;

create or replace function public.rim_admin_search_users(p_query text,p_limit integer default 50)
returns table(user_id uuid,email text,username text,display_name text,created_at timestamptz,last_sign_in_at timestamptz,last_seen_at timestamptz,role text)
language plpgsql stable security definer set search_path='' as $$ declare q text:=lower(trim(coalesce(p_query,''))); begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 if length(q)<2 then return; end if;
 return query select u.id::uuid,u.email::text,p.username::text,p.display_name::text,u.created_at::timestamptz,u.last_sign_in_at::timestamptz,p.last_seen_at::timestamptz,coalesce(r.role,'user')::text from auth.users u left join public.profiles p on p.id=u.id left join public.app_user_roles r on r.user_id=u.id where lower(coalesce(p.username,'')) like '%'||q||'%' or lower(coalesce(p.display_name,'')) like '%'||q||'%' or lower(coalesce(u.email,'')) like '%'||q||'%' order by u.created_at desc limit greatest(1,least(coalesce(p_limit,50),100));
end $$;

create or replace function public.rim_admin_list_sessions(p_user_id uuid default null)
returns table(session_id uuid,user_id uuid,email text,username text,display_name text,created_at timestamptz,updated_at timestamptz,not_after timestamptz,user_agent text,ip text)
language plpgsql stable security definer set search_path='' as $$ begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 return query select s.id,s.user_id,u.email::text,p.username::text,p.display_name::text,s.created_at,s.updated_at,s.not_after,s.user_agent,s.ip::text from auth.sessions s join auth.users u on u.id=s.user_id left join public.profiles p on p.id=s.user_id where (p_user_id is null or s.user_id=p_user_id) and (s.not_after is null or s.not_after>now()) order by s.updated_at desc limit 300;
end $$;
create or replace function public.rim_user_list_sessions()
returns table(session_id uuid,created_at timestamptz,updated_at timestamptz,not_after timestamptz,user_agent text,ip text,is_current boolean)
language plpgsql stable security definer set search_path='' as $$ declare sid uuid; begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 return query select s.id,s.created_at,s.updated_at,s.not_after,s.user_agent,s.ip::text,(s.id=sid) from auth.sessions s where s.user_id=auth.uid() and (s.not_after is null or s.not_after>now()) order by s.updated_at desc limit 50;
end $$;
create or replace function public.rim_admin_revoke_session(p_session_id uuid) returns boolean language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 delete from auth.sessions where id=p_session_id; return found;
end $$;
create or replace function public.rim_user_revoke_session(p_session_id uuid) returns boolean language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 delete from auth.sessions where id=p_session_id and user_id=auth.uid(); return found;
end $$;
create or replace function public.rim_admin_send_notice(p_user_id uuid,p_title text,p_body text) returns integer language plpgsql security definer set search_path='' as $$ declare n integer; begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 if length(trim(coalesce(p_title,''))) not between 1 and 120 or length(trim(coalesce(p_body,''))) not between 1 and 3000 then raise exception 'Заполните заголовок и текст (до 3000 символов)'; end if;
 if p_user_id is null then insert into public.app_notifications(user_id,notification_type,title,body) select id,'admin_announcement',trim(p_title),trim(p_body) from auth.users; get diagnostics n=row_count;
 else insert into public.app_notifications(user_id,notification_type,title,body) select id,'admin_announcement',trim(p_title),trim(p_body) from auth.users where id=p_user_id; get diagnostics n=row_count; end if;
 return n;
end $$;

create or replace function public.rim_admin_dashboard_stats() returns jsonb language plpgsql stable security definer set search_path='' as $$ declare result jsonb; begin
 if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then raise exception 'Доступ только для суперадминистратора'; end if;
 select jsonb_build_object(
 'users_total',(select count(*) from auth.users),
 'users_active_24h',(select count(*) from auth.users where last_sign_in_at>=now()-interval '24 hours'),
 'channels_total',(select count(*) from public.channels),
 'groups_total',(select count(*) from public.conversations where type='group'),
 'direct_chats_total',(select count(*) from public.conversations where type='direct'),
 'messages_total',(select count(*) from public.chat_messages),
 'comments_total',(select count(*) from public.channel_post_comments),
 'polls_total',(select count(*) from public.channel_polls),
 'poll_votes_total',(select count(*) from public.channel_poll_votes),
 'reports_new',(select count(*) from public.user_reports where status='new'),
 'ads_total',(select count(*) from public.ad_campaigns),
 'ad_impressions_24h',(select count(*) from public.ad_events where event_type='impression' and created_at>=now()-interval '24 hours'),
 'ad_clicks_24h',(select count(*) from public.ad_events where event_type='click' and created_at>=now()-interval '24 hours'),
 'sessions_active',(select count(*) from auth.sessions where not_after is null or not_after>now()),
 'sessions_24h',(select count(*) from auth.sessions where updated_at>=now()-interval '24 hours'),
 'events_24h',(select count(*) from public.app_analytics_events where created_at>=now()-interval '24 hours'),
 'paid_contracts_total',(select coalesce(sum(f.contract_amount),0) from public.ad_campaign_financials f where f.payment_status='paid')
 ) into result; return result;
end $$;
grant execute on function public.rim_group_update_settings(uuid,text,text,boolean,text) to authenticated;
grant execute on function public.rim_group_add_member(uuid,text) to authenticated;
grant execute on function public.rim_group_remove_member(uuid,uuid) to authenticated;
grant execute on function public.rim_group_set_member_role(uuid,uuid,text) to authenticated;
grant execute on function public.rim_group_leave(uuid) to authenticated;
grant execute on function public.rim_admin_search_users(text,integer) to authenticated;
grant execute on function public.rim_admin_list_sessions(uuid) to authenticated;
grant execute on function public.rim_user_list_sessions() to authenticated;
grant execute on function public.rim_admin_revoke_session(uuid) to authenticated;
grant execute on function public.rim_user_revoke_session(uuid) to authenticated;
grant execute on function public.rim_admin_send_notice(uuid,text,text) to authenticated;
grant execute on function public.rim_admin_dashboard_stats() to authenticated;
grant select,insert,update,delete on public.channel_polls to authenticated;
grant select,insert,update,delete on public.channel_poll_votes to authenticated;
grant insert,select on public.app_analytics_events to authenticated;
notify pgrst,'reload schema';
