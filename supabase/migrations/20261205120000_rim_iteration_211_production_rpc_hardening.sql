-- RIM Iteration 211 — production RPC hardening.
-- Validated against the live schema on 2026-12-05:
--   * all referenced tables/columns and required indexes exist;
--   * function signatures and current grants were inspected before replacement.
-- Scope: idempotent RPC replacements only. No broad role/default-privilege changes.

begin;

create or replace function public.rim_channel_join_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_channel_id uuid;
  v_invite_id uuid;
  v_revoked boolean;
  v_expires_at timestamptz;
  v_max_uses integer;
  v_uses_count integer;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  if p_code is null or pg_catalog.length(p_code) not between 1 and 128 then
    raise exception 'Недействительный код приглашения' using errcode = '22023';
  end if;

  select i.channel_id, i.id, i.revoked, i.expires_at, i.max_uses, i.uses_count
    into v_channel_id, v_invite_id, v_revoked, v_expires_at, v_max_uses, v_uses_count
  from public.channel_invite_links i
  where i.invite_code = p_code
  for update;

  if not found then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_channel_id::text || ':' || v_actor::text, 0)
  );

  if exists (
    select 1
    from public.channel_member_moderation m
    where m.channel_id = v_channel_id
      and m.user_id = v_actor
      and m.action = 'ban'
      and (m.expires_at is null or m.expires_at > pg_catalog.statement_timestamp())
  ) then
    raise exception 'Доступ к каналу ограничен администрацией' using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.channel_members m
    where m.channel_id = v_channel_id and m.user_id = v_actor
  ) then
    return v_channel_id;
  end if;

  if v_revoked
     or (v_expires_at is not null and v_expires_at <= pg_catalog.statement_timestamp())
     or (v_max_uses is not null and v_uses_count >= v_max_uses) then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  update public.channel_invite_links i
     set uses_count = i.uses_count + 1
   where i.id = v_invite_id
     and i.revoked is false
     and (i.expires_at is null or i.expires_at > pg_catalog.statement_timestamp())
     and (i.max_uses is null or i.uses_count < i.max_uses);

  if not found then
    raise exception 'Приглашение недействительно, отозвано или исчерпало лимит' using errcode = '22023';
  end if;

  insert into public.channel_members(channel_id, user_id, role)
  values (v_channel_id, v_actor, 'subscriber')
  on conflict (channel_id, user_id) do nothing;

  return v_channel_id;
end;
$function$;

create or replace function public.rim_group_join_invite(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_group_id uuid;
  v_e2e_mode text;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;
  if p_code is null or pg_catalog.length(p_code) not between 1 and 128 then
    raise exception 'Ссылка приглашения недействительна' using errcode = '22023';
  end if;

  select c.id, c.e2e_mode
    into v_group_id, v_e2e_mode
  from public.conversations c
  where c.type = 'group' and c.invite_code = p_code
  for update;

  if not found then
    raise exception 'Ссылка приглашения недействительна или отозвана' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.rim_zladen_bans b
    where b.conversation_id = v_group_id and b.user_id = v_actor
  ) then
    raise exception 'Вам запрещено вступать в эту группу' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.conversation_members m
    where m.conversation_id = v_group_id and m.user_id = v_actor
  ) then
    return v_group_id;
  end if;

  if coalesce(v_e2e_mode, 'off') in ('pending', 'required') then
    raise exception 'Для вступления в E2E-группу требуется отдельная процедура проверки устройств' using errcode = '42501';
  end if;

  insert into public.conversation_members(conversation_id, user_id, role)
  values (v_group_id, v_actor, 'member')
  on conflict (conversation_id, user_id) do nothing;

  return v_group_id;
end;
$function$;

create or replace function public.rim_group_add_member(p_conversation_id uuid, p_username text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_e2e_mode text;
  v_target uuid;
begin
  if v_actor is null then
    raise exception 'Требуется вход' using errcode = '28000';
  end if;

  select c.e2e_mode
    into v_e2e_mode
  from public.conversations c
  where c.id = p_conversation_id and c.type = 'group'
  for update;

  if not found then
    raise exception 'Группа не найдена' using errcode = 'P0002';
  end if;

  if not public.rim_group_can_manage(p_conversation_id) then
    raise exception 'Недостаточно прав для добавления участников' using errcode = '42501';
  end if;

  select p.id
    into v_target
  from public.profiles p
  where lower(p.username) = lower(trim(both '@' from p_username));

  if v_target is null then
    raise exception 'Пользователь не найден' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.rim_zladen_bans b
    where b.conversation_id = p_conversation_id and b.user_id = v_target
  ) then
    raise exception 'Пользователю запрещено вступать в эту группу' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.conversation_members m
    where m.conversation_id = p_conversation_id and m.user_id = v_target
  ) then
    return v_target;
  end if;

  if coalesce(v_e2e_mode, 'off') in ('pending', 'required') then
    raise exception 'Нельзя добавлять участников в E2E-группу без процедуры проверки устройств' using errcode = '42501';
  end if;

  insert into public.conversation_members(conversation_id, user_id, role)
  values (p_conversation_id, v_target, 'member')
  on conflict (conversation_id, user_id) do nothing;

  return v_target;
end;
$function$;

create or replace function public.rim_channel_join(p_channel_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_public boolean;
  v_owner uuid;
begin
  if v_actor is null then
    raise exception 'Необходима авторизация' using errcode = '28000';
  end if;
  if p_channel_id is null then
    raise exception 'Канал не указан' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_channel_id::text || ':' || v_actor::text, 0)
  );

  select c.is_public, c.owner_id
    into v_public, v_owner
  from public.channels c
  where c.id = p_channel_id;

  if v_owner is null then
    raise exception 'Канал не найден' using errcode = 'P0002';
  end if;
  if not coalesce(v_public, false) and v_owner <> v_actor then
    raise exception 'Канал закрытый: требуется приглашение' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.channel_member_moderation m
    where m.channel_id = p_channel_id
      and m.user_id = v_actor
      and m.action = 'ban'
      and (m.expires_at is null or m.expires_at > pg_catalog.statement_timestamp())
  ) then
    raise exception 'Доступ к каналу ограничен администрацией' using errcode = '42501';
  end if;

  insert into public.channel_members(channel_id, user_id, role)
  values (p_channel_id, v_actor, 'subscriber')
  on conflict (channel_id, user_id) do nothing;
end;
$function$;

create or replace function public.app_record_spam_event(
  p_event_type text,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_metadata jsonb := coalesce(p_metadata, '{}'::jsonb);
  v_recent bigint;
begin
  if v_actor is null then
    raise exception 'Необходима авторизация' using errcode = '28000';
  end if;

  if p_event_type is null
     or pg_catalog.length(pg_catalog.btrim(p_event_type)) not between 1 and 80 then
    raise exception 'Недопустимый тип события' using errcode = '22023';
  end if;

  if pg_catalog.pg_column_size(v_metadata) > 4096 then
    raise exception 'Метаданные события превышают допустимый размер' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_actor::text, 0)
  );

  select count(*)
    into v_recent
  from public.spam_events e
  where e.user_id = v_actor
    and e.created_at > pg_catalog.statement_timestamp() - interval '1 minute';

  if v_recent >= 60 then
    raise exception 'Превышен лимит событий безопасности' using errcode = 'P0001';
  end if;

  insert into public.spam_events(user_id, event_type, metadata)
  values (v_actor, pg_catalog.btrim(p_event_type), v_metadata);
end;
$function$;

create or replace function public.rim_admin_analytics_timeseries(p_days integer default 14)
returns table(
  day date,
  registrations bigint,
  active_users bigint,
  messages bigint,
  comments bigint,
  channel_views bigint,
  ad_impressions bigint,
  ad_clicks bigint,
  poll_votes bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_days integer := greatest(1, least(coalesce(p_days, 14), 90));
  v_start date := current_date - v_days + 1;
  v_end date := current_date + 1;
begin
  if auth.uid() is null
     or not exists (
       select 1 from public.app_user_roles r
       where r.user_id = auth.uid() and r.role = 'superadmin'
     ) then
    raise exception 'Доступ только для суперадминистратора' using errcode = '42501';
  end if;

  return query
  with days as (
    select generate_series(v_start::timestamp, (v_end - 1)::timestamp, interval '1 day')::date as day_key
  ),
  registrations as (
    select u.created_at::date as day_key, count(*) as registration_count
    from auth.users u
    where u.created_at >= v_start::timestamptz
      and u.created_at < v_end::timestamptz
    group by 1
  ),
  activity as (
    select
      e.created_at::date as day_key,
      count(distinct e.user_id) as active_user_count,
      count(*) filter (where e.event_type = 'channel_view') as channel_view_count
    from public.app_analytics_events e
    where e.created_at >= v_start::timestamptz
      and e.created_at < v_end::timestamptz
    group by 1
  ),
  messages as (
    select m.created_at::date as day_key, count(*) as message_count
    from public.chat_messages m
    where m.created_at >= v_start::timestamptz
      and m.created_at < v_end::timestamptz
    group by 1
  ),
  comments as (
    select c.created_at::date as day_key, count(*) as comment_count
    from public.channel_post_comments c
    where c.created_at >= v_start::timestamptz
      and c.created_at < v_end::timestamptz
    group by 1
  ),
  ad_activity as (
    select
      a.created_at::date as day_key,
      count(*) filter (where a.event_type = 'impression') as impression_count,
      count(*) filter (where a.event_type = 'click') as click_count
    from public.ad_events a
    where a.created_at >= v_start::timestamptz
      and a.created_at < v_end::timestamptz
    group by 1
  ),
  poll_votes as (
    select v.created_at::date as day_key, count(*) as vote_count
    from public.channel_poll_votes v
    where v.created_at >= v_start::timestamptz
      and v.created_at < v_end::timestamptz
    group by 1
  )
  select
    d.day_key,
    coalesce(r.registration_count, 0),
    coalesce(a.active_user_count, 0),
    coalesce(m.message_count, 0),
    coalesce(c.comment_count, 0),
    coalesce(a.channel_view_count, 0),
    coalesce(ad.impression_count, 0),
    coalesce(ad.click_count, 0),
    coalesce(pv.vote_count, 0)
  from days d
  left join registrations r on r.day_key = d.day_key
  left join activity a on a.day_key = d.day_key
  left join messages m on m.day_key = d.day_key
  left join comments c on c.day_key = d.day_key
  left join ad_activity ad on ad.day_key = d.day_key
  left join poll_votes pv on pv.day_key = d.day_key
  order by d.day_key;
end;
$function$;

commit;
