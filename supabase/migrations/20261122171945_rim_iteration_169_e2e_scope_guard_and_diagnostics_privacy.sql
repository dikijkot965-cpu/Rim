-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

-- Iteration 169: idempotent secret-chat creation, current device registry readiness,
-- and server-side privacy/rate guards for the existing diagnostics table.

create or replace function public.rim_create_secret_direct_chat(p_other_user uuid)
returns uuid language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid := auth.uid();
  v_conversation uuid;
  v_pair_key text;
begin
  if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_other_user is null or p_other_user = v_user then raise exception 'invalid_secret_chat_peer' using errcode='22023'; end if;
  if not exists(select 1 from public.profiles where id=p_other_user) then raise exception 'user_not_found' using errcode='P0002'; end if;
  if exists(select 1 from public.user_blocks b where (b.blocker_id=v_user and b.blocked_id=p_other_user) or (b.blocker_id=p_other_user and b.blocked_id=v_user)) then
    raise exception 'user_blocked' using errcode='42501';
  end if;

  v_pair_key := least(v_user::text,p_other_user::text)||':'||greatest(v_user::text,p_other_user::text);
  perform pg_advisory_xact_lock(hashtextextended(v_pair_key,0));

  select c.id into v_conversation
  from public.conversations c
  where c.type='direct' and c.is_secret is true and c.e2e_mode='required'
    and exists(select 1 from public.conversation_members m where m.conversation_id=c.id and m.user_id=v_user)
    and exists(select 1 from public.conversation_members m where m.conversation_id=c.id and m.user_id=p_other_user)
    and (select count(*) from public.conversation_members m where m.conversation_id=c.id)=2
  order by c.created_at desc limit 1;
  if v_conversation is not null then return v_conversation; end if;

  insert into public.conversations(type,created_by,title,is_private,is_secret,e2e_mode,e2e_epoch,e2e_protocol)
  values('direct',v_user,null,true,true,'required',1,'OPEN-E2EE-SP1') returning id into v_conversation;
  insert into public.conversation_members(conversation_id,user_id)
  values(v_conversation,v_user),(v_conversation,p_other_user) on conflict do nothing;
  return v_conversation;
end;
$$;
revoke all on function public.rim_create_secret_direct_chat(uuid) from public,anon;
grant execute on function public.rim_create_secret_direct_chat(uuid) to authenticated;

create or replace function public.rim_e2e_request_scope_enable(p_scope_type text,p_scope_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_user uuid:=auth.uid();
  v_total integer:=0;
  v_ready integer:=0;
  v_is_manager boolean:=false;
  v_epoch bigint:=0;
  v_mode text;
begin
  if v_user is null then raise exception 'authentication_required' using errcode='28000'; end if;
  if p_scope_id is null or p_scope_type is null or p_scope_type not in ('group','private_channel') then
    raise exception 'use_secret_direct_chat_for_direct_scope' using errcode='22023';
  end if;
  if p_scope_type='group' then
    if not exists(select 1 from public.conversation_members where conversation_id=p_scope_id and user_id=v_user) then
      raise exception 'conversation_access_denied' using errcode='42501';
    end if;
    select (c.created_by=v_user or exists(select 1 from public.conversation_members m where m.conversation_id=c.id and m.user_id=v_user and m.role in ('owner','admin'))),c.e2e_epoch,c.e2e_mode
      into v_is_manager,v_epoch,v_mode from public.conversations c where c.id=p_scope_id and c.type='group' and c.is_private is true;
    if not found or not v_is_manager then raise exception 'e2e_requires_private_group_manager' using errcode='42501'; end if;
    if v_mode='required' then raise exception 'e2e_scope_already_required' using errcode='23514'; end if;
    select count(distinct user_id) into v_total from public.conversation_members where conversation_id=p_scope_id;
    select count(distinct m.user_id) into v_ready from public.conversation_members m
      where m.conversation_id=p_scope_id and exists(select 1 from public.rim_e2e_relay_devices d
        where d.user_id=m.user_id and d.status='active' and d.registered=true and d.enabled=true and d.protocol_profile='OPEN-E2EE-SP1');
    if v_mode='off' then
      update public.conversations set e2e_mode='pending',e2e_protocol='OPEN-E2EE-SP1',e2e_epoch=coalesce(e2e_epoch,0)+1
        where id=p_scope_id returning e2e_epoch into v_epoch;
    end if;
  else
    if not exists(select 1 from public.channel_members where channel_id=p_scope_id and user_id=v_user) then
      raise exception 'channel_access_denied' using errcode='42501';
    end if;
    select (c.owner_id=v_user or exists(select 1 from public.channel_members m where m.channel_id=c.id and m.user_id=v_user and m.role in ('owner','admin','moderator'))),c.e2e_epoch,c.e2e_mode
      into v_is_manager,v_epoch,v_mode from public.channels c where c.id=p_scope_id and c.is_public is false;
    if not found or not v_is_manager then raise exception 'e2e_requires_private_channel_manager' using errcode='42501'; end if;
    if v_mode='required' then raise exception 'e2e_scope_already_required' using errcode='23514'; end if;
    select count(distinct user_id) into v_total from public.channel_members where channel_id=p_scope_id;
    select count(distinct m.user_id) into v_ready from public.channel_members m
      where m.channel_id=p_scope_id and exists(select 1 from public.rim_e2e_relay_devices d
        where d.user_id=m.user_id and d.status='active' and d.registered=true and d.enabled=true and d.protocol_profile='OPEN-E2EE-SP1');
    if v_mode='off' then
      update public.channels set e2e_mode='pending',e2e_protocol='OPEN-E2EE-SP1',e2e_epoch=coalesce(e2e_epoch,0)+1
        where id=p_scope_id returning e2e_epoch into v_epoch;
    end if;
  end if;
  return jsonb_build_object('scope_type',p_scope_type,'scope_id',p_scope_id,'mode','pending','epoch',v_epoch,
    'members_total',v_total,'members_ready',v_ready,'ready',v_total>0 and v_total=v_ready,
    'note','Pending only. E2E remains inactive until a trusted deployment enables the complete encrypted message path.');
end;
$$;
revoke all on function public.rim_e2e_request_scope_enable(text,uuid) from public,anon;
grant execute on function public.rim_e2e_request_scope_enable(text,uuid) to authenticated;

create or replace function private.rim_guard_e2e_diagnostics_metadata()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public, private, auth
as $$
declare v_key text;
begin
  if auth.role()<>'service_role' and new.user_id is distinct from auth.uid() then
    raise exception 'diagnostics_user_mismatch' using errcode='42501';
  end if;
  if jsonb_typeof(new.metadata)<>'object' or pg_column_size(new.metadata)>4096 then
    raise exception 'invalid_e2e_diagnostics_metadata' using errcode='22023';
  end if;
  if exists(select 1 from jsonb_each(new.metadata) e where jsonb_typeof(e.value) not in ('string','number','boolean','null')) then
    raise exception 'nested_e2e_diagnostics_metadata_rejected' using errcode='22023';
  end if;
  for v_key in select key from jsonb_each(new.metadata) loop
    if lower(v_key) ~ '(body|content|plaintext|message|token|password|secret|private.?key|seed|recovery|ciphertext|authorization|email|phone)' then
      raise exception 'sensitive_e2e_diagnostics_metadata_rejected' using errcode='22023';
    end if;
  end loop;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text,0));
  if (select count(*) from public.rim_e2e_diagnostics d where d.user_id=new.user_id and d.created_at>now()-interval '1 minute')>=120 then
    raise exception 'e2e_diagnostics_rate_limited' using errcode='P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.rim_guard_e2e_diagnostics_metadata() from public,anon,authenticated;
drop trigger if exists rim_guard_e2e_diagnostics_metadata on public.rim_e2e_diagnostics;
create trigger rim_guard_e2e_diagnostics_metadata before insert or update of user_id,metadata on public.rim_e2e_diagnostics
for each row execute function private.rim_guard_e2e_diagnostics_metadata();
