-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

-- RIM release stabilization migration — 2026-11-04
create table if not exists public.rim_favorite_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null default 'text' check (item_type in ('text','link','message','file')),
  title text not null default 'Сохранённый материал' check (char_length(title) <= 160),
  body text not null default '' check (char_length(body) <= 20000),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists rim_favorite_items_user_created_idx on public.rim_favorite_items(user_id, created_at desc);
alter table public.rim_favorite_items enable row level security;
drop policy if exists "Users read own RIM favorites" on public.rim_favorite_items;
create policy "Users read own RIM favorites" on public.rim_favorite_items for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users insert own RIM favorites" on public.rim_favorite_items;
create policy "Users insert own RIM favorites" on public.rim_favorite_items for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users update own RIM favorites" on public.rim_favorite_items;
create policy "Users update own RIM favorites" on public.rim_favorite_items for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users delete own RIM favorites" on public.rim_favorite_items;
create policy "Users delete own RIM favorites" on public.rim_favorite_items for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.rim_favorite_items to authenticated;

create table if not exists public.rim_writer_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Без названия' check (char_length(title) between 1 and 160),
  content text not null default '' check (char_length(content) <= 1000000),
  folder text not null default 'Основное' check (char_length(folder) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists rim_writer_documents_user_updated_idx on public.rim_writer_documents(user_id, updated_at desc);
alter table public.rim_writer_documents enable row level security;
drop policy if exists "Users read own RIM writer documents" on public.rim_writer_documents;
create policy "Users read own RIM writer documents" on public.rim_writer_documents for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users insert own RIM writer documents" on public.rim_writer_documents;
create policy "Users insert own RIM writer documents" on public.rim_writer_documents for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users update own RIM writer documents" on public.rim_writer_documents;
create policy "Users update own RIM writer documents" on public.rim_writer_documents for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "Users delete own RIM writer documents" on public.rim_writer_documents;
create policy "Users delete own RIM writer documents" on public.rim_writer_documents for delete to authenticated using ((select auth.uid()) = user_id);
grant select, insert, update, delete on public.rim_writer_documents to authenticated;

create or replace function public.rim_touch_writer_document_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
revoke all on function public.rim_touch_writer_document_updated_at() from public, anon, authenticated;
drop trigger if exists rim_writer_documents_touch_updated_at on public.rim_writer_documents;
create trigger rim_writer_documents_touch_updated_at before update on public.rim_writer_documents for each row execute function public.rim_touch_writer_document_updated_at();

alter table public.channels add column if not exists discussion_conversation_id uuid references public.conversations(id) on delete set null;
create index if not exists channels_discussion_conversation_idx on public.channels(discussion_conversation_id) where discussion_conversation_id is not null;

create table if not exists public.channel_discussion_sync (
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_membership boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(channel_id,user_id)
);
alter table public.channel_discussion_sync add column if not exists created_membership boolean not null default false;
alter table public.channel_discussion_sync enable row level security;
revoke all on public.channel_discussion_sync from anon, authenticated;

create or replace function public.rim_sync_channel_discussion_member()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_conversation uuid; v_created boolean := false;
begin
  if tg_op = 'INSERT' then
    select c.discussion_conversation_id into v_conversation from public.channels c where c.id = new.channel_id;
    if v_conversation is not null then
      insert into public.conversation_members(conversation_id,user_id) values(v_conversation,new.user_id)
      on conflict do nothing returning true into v_created;
      if not found then v_created := false; end if;
      insert into public.channel_discussion_sync(channel_id,user_id,conversation_id,created_membership)
      values(new.channel_id,new.user_id,v_conversation,v_created)
      on conflict(channel_id,user_id) do update set conversation_id=excluded.conversation_id,created_membership=excluded.created_membership;
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    delete from public.channel_discussion_sync s where s.channel_id=old.channel_id and s.user_id=old.user_id
    returning s.conversation_id,s.created_membership into v_conversation,v_created;
    if v_conversation is not null and v_created then
      delete from public.conversation_members cm where cm.conversation_id=v_conversation and cm.user_id=old.user_id;
    end if;
    return old;
  end if;
  return null;
end;
$$;
revoke all on function public.rim_sync_channel_discussion_member() from public, anon, authenticated;
drop trigger if exists rim_channel_member_discussion_sync on public.channel_members;
create trigger rim_channel_member_discussion_sync after insert or delete on public.channel_members for each row execute function public.rim_sync_channel_discussion_member();

create or replace function public.rim_sync_channel_discussion_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare r record; v_created boolean;
begin
  if old.discussion_conversation_id is distinct from new.discussion_conversation_id then
    delete from public.conversation_members cm using public.channel_discussion_sync s
    where s.channel_id=new.id and s.created_membership=true and cm.conversation_id=s.conversation_id and cm.user_id=s.user_id;
    delete from public.channel_discussion_sync where channel_id=new.id;
    if new.discussion_conversation_id is not null then
      for r in select user_id from public.channel_members where channel_id=new.id union select new.owner_id
      loop
        insert into public.conversation_members(conversation_id,user_id) values(new.discussion_conversation_id,r.user_id)
        on conflict do nothing returning true into v_created;
        if not found then v_created := false; end if;
        insert into public.channel_discussion_sync(channel_id,user_id,conversation_id,created_membership)
        values(new.id,r.user_id,new.discussion_conversation_id,v_created)
        on conflict(channel_id,user_id) do update set conversation_id=excluded.conversation_id,created_membership=excluded.created_membership;
      end loop;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.rim_sync_channel_discussion_link() from public, anon, authenticated;
drop trigger if exists rim_channel_discussion_link_sync on public.channels;
create trigger rim_channel_discussion_link_sync after update of discussion_conversation_id on public.channels for each row execute function public.rim_sync_channel_discussion_link();

create or replace function public.rim_set_channel_discussion(p_channel_id uuid,p_conversation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_type text;
begin
  if auth.uid() is null then raise exception 'Необходима авторизация'; end if;
  select owner_id into v_owner from public.channels where id=p_channel_id;
  if v_owner is null then raise exception 'Канал не найден'; end if;
  if v_owner <> auth.uid() and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
    raise exception 'Недостаточно прав для управления каналом';
  end if;
  if p_conversation_id is not null then
    select type into v_type from public.conversations where id=p_conversation_id;
    if v_type is distinct from 'group' then raise exception 'Для обсуждения можно выбрать только групповую беседу'; end if;
    if not exists(select 1 from public.conversation_members cm where cm.conversation_id=p_conversation_id and cm.user_id=auth.uid()) then
      raise exception 'Сначала вступите в выбранную группу';
    end if;
  end if;
  update public.channels set discussion_conversation_id=p_conversation_id where id=p_channel_id;
end;
$$;
revoke all on function public.rim_set_channel_discussion(uuid,uuid) from public, anon;
grant execute on function public.rim_set_channel_discussion(uuid,uuid) to authenticated;

create or replace function public.rim_admin_list_users(p_limit integer default 100,p_offset integer default 0)
returns table(user_id uuid,email text,username text,display_name text,created_at timestamptz,last_sign_in_at timestamptz,last_seen_at timestamptz,role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
    raise exception 'Доступ только для суперадминистратора';
  end if;
  return query
  select u.id,u.email,p.username,p.display_name,u.created_at,u.last_sign_in_at,p.last_seen_at,coalesce(r.role,'user')
  from auth.users u left join public.profiles p on p.id=u.id left join public.app_user_roles r on r.user_id=u.id
  order by u.created_at desc limit greatest(1,least(coalesce(p_limit,100),250)) offset greatest(coalesce(p_offset,0),0);
end;
$$;
revoke all on function public.rim_admin_list_users(integer,integer) from public, anon;
grant execute on function public.rim_admin_list_users(integer,integer) to authenticated;

create or replace function public.rim_admin_update_user_role(p_user_id uuid,p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
    raise exception 'Доступ только для суперадминистратора';
  end if;
  if p_role not in ('user','moderator','admin','superadmin') then raise exception 'Недопустимая роль'; end if;
  if p_user_id=auth.uid() and p_role<>'superadmin' then raise exception 'Нельзя снять собственные права суперадминистратора'; end if;
  if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'Пользователь не найден'; end if;
  insert into public.app_user_roles(user_id,role,permissions) values(p_user_id,p_role,'{}'::jsonb)
  on conflict(user_id) do update set role=excluded.role;
end;
$$;
revoke all on function public.rim_admin_update_user_role(uuid,text) from public, anon;
grant execute on function public.rim_admin_update_user_role(uuid,text) to authenticated;

create or replace function public.rim_admin_dashboard_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
    raise exception 'Доступ только для суперадминистратора';
  end if;
  select jsonb_build_object(
    'users_total',(select count(*) from auth.users),
    'users_active_24h',(select count(*) from auth.users where last_sign_in_at >= now()-interval '24 hours'),
    'channels_total',(select count(*) from public.channels),
    'groups_total',(select count(*) from public.conversations where type='group'),
    'direct_chats_total',(select count(*) from public.conversations where type='direct'),
    'messages_total',(select count(*) from public.chat_messages),
    'reports_new',(select count(*) from public.user_reports where status='new'),
    'ads_total',(select count(*) from public.ad_campaigns),
    'paid_contracts_total',(select coalesce(sum(f.contract_amount),0) from public.ad_campaign_financials f where f.payment_status='paid')
  ) into result;
  return result;
end;
$$;
revoke all on function public.rim_admin_dashboard_stats() from public, anon;
grant execute on function public.rim_admin_dashboard_stats() to authenticated;

notify pgrst, 'reload schema';
