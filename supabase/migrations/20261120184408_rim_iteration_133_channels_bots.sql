-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_channel_review_join_request(p_request_id uuid, p_decision text)
returns boolean language plpgsql security invoker set search_path=pg_catalog,public,auth
as $$
declare v_request public.channel_join_requests%rowtype;
begin
 if auth.uid() is null or p_decision not in ('approved','rejected') then raise exception 'invalid_request'; end if;
 select * into v_request from public.channel_join_requests where id=p_request_id and status='pending' for update;
 if not found then return false; end if;
 if not public.app_can_manage_channel(v_request.channel_id) then raise exception 'not_channel_manager'; end if;
 update public.channel_join_requests set status=p_decision,reviewed_by=auth.uid(),reviewed_at=now() where id=p_request_id and status='pending';
 if p_decision='approved' then
  insert into public.channel_members(channel_id,user_id,role) values(v_request.channel_id,v_request.user_id,'subscriber') on conflict(channel_id,user_id) do nothing;
 end if;
 return true;
end; $$;
revoke all on function public.rim_channel_review_join_request(uuid,text) from public,anon;
grant execute on function public.rim_channel_review_join_request(uuid,text) to authenticated;
create or replace function public.rim_channel_publish_scheduled(p_scheduled_id uuid)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public,auth
as $$
declare v_item public.channel_scheduled_posts%rowtype; v_post_id uuid;
begin
 if auth.uid() is null then raise exception 'authentication_required'; end if;
 select * into v_item from public.channel_scheduled_posts where id=p_scheduled_id and status='scheduled' for update;
 if not found then return null; end if;
 if not public.app_can_manage_channel(v_item.channel_id) then raise exception 'not_channel_manager'; end if;
 insert into public.channel_posts(channel_id,author_id,body) values(v_item.channel_id,v_item.author_id,v_item.body) returning id into v_post_id;
 update public.channel_scheduled_posts set status='published',published_post_id=v_post_id where id=v_item.id;
 return v_post_id;
end; $$;
revoke all on function public.rim_channel_publish_scheduled(uuid) from public,anon;
grant execute on function public.rim_channel_publish_scheduled(uuid) to authenticated;
create index if not exists idx_channel_join_requests_pending_created on public.channel_join_requests(channel_id,created_at) where status='pending';
create index if not exists idx_channel_scheduled_posts_queue on public.channel_scheduled_posts(channel_id,scheduled_at) where status='scheduled';
create table if not exists public.rim_bots(id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id) on delete cascade,bot_user_id uuid not null unique references auth.users(id) on delete cascade,username text not null unique,display_name text not null,description text not null default '',token_hash text not null,is_active boolean not null default true,commands jsonb not null default '[]'::jsonb,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),constraint rim_bots_username_format check(username ~ '^[a-z][a-z0-9_]{2,18}bot$'),constraint rim_bots_token_hash_format check(token_hash ~ '^[0-9a-f]{64}$'));
create table if not exists public.rim_bot_updates(id bigint generated always as identity primary key,bot_id uuid not null references public.rim_bots(id) on delete cascade,update_type text not null default 'message',payload jsonb not null,created_at timestamptz not null default now(),consumed_at timestamptz);
create index if not exists idx_rim_bots_owner_created on public.rim_bots(owner_id,created_at desc);
create index if not exists idx_rim_bot_updates_poll on public.rim_bot_updates(bot_id,id) where consumed_at is null;
alter table public.rim_bots enable row level security; alter table public.rim_bot_updates enable row level security;
revoke all on public.rim_bots from anon,authenticated; grant select(id,owner_id,username,display_name,description,is_active,commands,created_at,updated_at) on public.rim_bots to authenticated;
create policy rim_bots_owner_read on public.rim_bots for select to authenticated using(owner_id=(select auth.uid()));
revoke all on public.rim_bot_updates from anon,authenticated; grant all on public.rim_bots,public.rim_bot_updates to service_role;
create or replace function private.rim_capture_bot_message() returns trigger language plpgsql security definer set search_path=pg_catalog,public,private
as $$
declare v_bot record; v_update_id bigint;
begin
 for v_bot in select b.id from public.rim_bots b join public.conversation_members cm on cm.user_id=b.bot_user_id and cm.conversation_id=new.conversation_id where b.is_active=true and b.bot_user_id<>new.sender_id loop
  insert into public.rim_bot_updates(bot_id,update_type,payload) values(v_bot.id,'message',jsonb_build_object('message',jsonb_build_object('message_id',new.id,'chat_id',new.conversation_id,'from_user_id',new.sender_id,'text',new.body,'date',new.created_at))) returning id into v_update_id;
  update public.rim_bot_updates set payload=jsonb_set(payload,'{update_id}',to_jsonb(v_update_id),true) where id=v_update_id;
 end loop; return new;
end; $$;
revoke all on function private.rim_capture_bot_message() from public,anon,authenticated;
drop trigger if exists rim_capture_bot_message on public.chat_messages;
create trigger rim_capture_bot_message after insert on public.chat_messages for each row execute function private.rim_capture_bot_message();
create or replace function public.rim_bot_fetch_updates(p_bot_id uuid,p_offset bigint default 0,p_limit integer default 50) returns setof public.rim_bot_updates language sql security definer set search_path=pg_catalog,public
as $$ select * from public.rim_bot_updates where bot_id=p_bot_id and id>greatest(p_offset,0) order by id asc limit least(greatest(p_limit,1),100); $$;
revoke all on function public.rim_bot_fetch_updates(uuid,bigint,integer) from public,anon,authenticated; grant execute on function public.rim_bot_fetch_updates(uuid,bigint,integer) to service_role;
create or replace function public.rim_bot_ack_updates(p_bot_id uuid,p_through_id bigint) returns integer language plpgsql security definer set search_path=pg_catalog,public
as $$ declare v_count integer; begin update public.rim_bot_updates set consumed_at=now() where bot_id=p_bot_id and id<=p_through_id and consumed_at is null; get diagnostics v_count=row_count; return v_count; end; $$;
revoke all on function public.rim_bot_ack_updates(uuid,bigint) from public,anon,authenticated; grant execute on function public.rim_bot_ack_updates(uuid,bigint) to service_role;
create or replace function public.rim_bot_send_message(p_bot_id uuid,p_chat_id uuid,p_text text) returns uuid language plpgsql security definer set search_path=pg_catalog,public
as $$ declare v_bot public.rim_bots%rowtype; v_message_id uuid; begin
 select * into v_bot from public.rim_bots where id=p_bot_id and is_active=true; if not found then raise exception 'bot_not_active'; end if;
 if p_text is null or length(btrim(p_text))=0 or length(p_text)>4096 then raise exception 'invalid_message_text'; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=p_chat_id and user_id=v_bot.bot_user_id) then raise exception 'bot_is_not_a_chat_member'; end if;
 insert into public.chat_messages(conversation_id,sender_id,body,client_message_id) values(p_chat_id,v_bot.bot_user_id,p_text,'bot:'||p_bot_id::text||':'||gen_random_uuid()::text) returning id into v_message_id;
 update public.conversations set last_message_at=now() where id=p_chat_id; return v_message_id;
end; $$;
revoke all on function public.rim_bot_send_message(uuid,uuid,text) from public,anon,authenticated; grant execute on function public.rim_bot_send_message(uuid,uuid,text) to service_role;
