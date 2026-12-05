-- Transaction-scoped capability for authenticated E2E scope activation.
create table if not exists private.rim_e2e_activation_context (
  transaction_id bigint not null,
  scope_type text not null check (scope_type in ('group', 'private_channel')),
  scope_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default pg_catalog.statement_timestamp(),
  primary key (transaction_id, scope_type, scope_id)
);
revoke all on table private.rim_e2e_activation_context from public, anon, authenticated;

create or replace function private.rim_guard_e2e_activation()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_scope_type text;
begin
  if new.e2e_mode = 'required' and coalesce(old.e2e_mode, 'off') <> 'required' then
    if auth.role() = 'service_role' then return new; end if;
    v_scope_type := case when tg_table_name = 'conversations' then 'group'
      when tg_table_name = 'channels' then 'private_channel' else null end;
    if v_scope_type is null or not exists (
      select 1 from private.rim_e2e_activation_context c
      where c.transaction_id = pg_catalog.txid_current()
        and c.scope_type = v_scope_type and c.scope_id = new.id and c.user_id = auth.uid()
    ) then
      raise exception 'e2e_activation_requires_trusted_deployment' using errcode = '42501';
    end if;
  end if;
  return new;
end
$function$;
revoke all on function private.rim_guard_e2e_activation() from public, anon, authenticated;

create or replace function public.rim_e2e_activate_scope(p_scope_type text, p_scope_id uuid)
returns jsonb language plpgsql security definer
set search_path = pg_catalog, public, auth as $function$
declare
  v_user uuid := auth.uid(); v_total integer := 0; v_ready integer := 0;
  v_manager boolean := false; v_epoch bigint := 0; v_mode text;
begin
  if v_user is null then raise exception 'authentication_required' using errcode = '28000'; end if;
  if p_scope_id is null or p_scope_type not in ('group', 'private_channel') then
    raise exception 'invalid_e2e_scope' using errcode = '22023';
  end if;
  if p_scope_type = 'group' then
    select (c.created_by = v_user or exists (
      select 1 from public.conversation_members m where m.conversation_id = c.id
        and m.user_id = v_user and m.role in ('owner', 'admin')
    )), c.e2e_epoch, c.e2e_mode
    into v_manager, v_epoch, v_mode
    from public.conversations c where c.id = p_scope_id and c.type = 'group' and c.is_private is true
    for update;
    if not found or not v_manager then raise exception 'e2e_requires_private_group_manager' using errcode = '42501'; end if;
    if not exists (select 1 from public.conversation_members where conversation_id = p_scope_id and user_id = v_user) then
      raise exception 'conversation_access_denied' using errcode = '42501';
    end if;
    select count(distinct user_id) into v_total from public.conversation_members where conversation_id = p_scope_id;
    if v_mode = 'required' then
      return jsonb_build_object('scope_type',p_scope_type,'scope_id',p_scope_id,'mode','required',
        'epoch',v_epoch,'members_total',v_total,'members_ready',null,'ready',true,'already_active',true);
    end if;
    if v_mode is distinct from 'pending' then raise exception 'e2e_scope_must_be_pending_before_activation' using errcode = '23514'; end if;
    select count(distinct m.user_id) into v_ready
    from public.conversation_members m where m.conversation_id = p_scope_id and exists (
      select 1 from public.rim_e2e_relay_devices d where d.user_id = m.user_id and d.status = 'active'
        and d.registered = true and d.enabled = true and d.protocol_profile = 'OPEN-E2EE-SP1'
    );
    if v_total < 2 or v_ready <> v_total then raise exception 'e2e_members_missing_devices:%/%',v_ready,v_total using errcode = '42501'; end if;
    insert into private.rim_e2e_activation_context(transaction_id,scope_type,scope_id,user_id)
    values (pg_catalog.txid_current(),'group',p_scope_id,v_user);
    update public.conversations set e2e_mode='required',e2e_protocol='OPEN-E2EE-SP1',
      e2e_epoch=coalesce(e2e_epoch,0)+1 where id=p_scope_id and e2e_mode='pending'
      returning e2e_epoch into v_epoch;
    delete from private.rim_e2e_activation_context where transaction_id=pg_catalog.txid_current()
      and scope_type='group' and scope_id=p_scope_id and user_id=v_user;
  else
    select (c.owner_id = v_user or exists (
      select 1 from public.channel_members m where m.channel_id = c.id
        and m.user_id = v_user and m.role in ('owner','admin','moderator')
    )), c.e2e_epoch, c.e2e_mode
    into v_manager, v_epoch, v_mode
    from public.channels c where c.id = p_scope_id and c.is_public is false
    for update;
    if not found or not v_manager then raise exception 'e2e_requires_private_channel_manager' using errcode = '42501'; end if;
    if not exists (select 1 from public.channel_members where channel_id = p_scope_id and user_id = v_user) then
      raise exception 'channel_access_denied' using errcode = '42501';
    end if;
    select count(distinct user_id) into v_total from public.channel_members where channel_id = p_scope_id;
    if v_mode = 'required' then
      return jsonb_build_object('scope_type',p_scope_type,'scope_id',p_scope_id,'mode','required',
        'epoch',v_epoch,'members_total',v_total,'members_ready',null,'ready',true,'already_active',true);
    end if;
    if v_mode is distinct from 'pending' then raise exception 'e2e_scope_must_be_pending_before_activation' using errcode = '23514'; end if;
    select count(distinct m.user_id) into v_ready
    from public.channel_members m where m.channel_id = p_scope_id and exists (
      select 1 from public.rim_e2e_relay_devices d where d.user_id = m.user_id and d.status = 'active'
        and d.registered = true and d.enabled = true and d.protocol_profile = 'OPEN-E2EE-SP1'
    );
    if v_total < 2 or v_ready <> v_total then raise exception 'e2e_members_missing_devices:%/%',v_ready,v_total using errcode = '42501'; end if;
    insert into private.rim_e2e_activation_context(transaction_id,scope_type,scope_id,user_id)
    values (pg_catalog.txid_current(),'private_channel',p_scope_id,v_user);
    update public.channels set e2e_mode='required',e2e_protocol='OPEN-E2EE-SP1',
      e2e_epoch=coalesce(e2e_epoch,0)+1 where id=p_scope_id and e2e_mode='pending'
      returning e2e_epoch into v_epoch;
    delete from private.rim_e2e_activation_context where transaction_id=pg_catalog.txid_current()
      and scope_type='private_channel' and scope_id=p_scope_id and user_id=v_user;
  end if;
  if v_epoch is null then raise exception 'e2e_activation_state_changed' using errcode = '40001'; end if;
  return jsonb_build_object('scope_type',p_scope_type,'scope_id',p_scope_id,'mode','required',
    'epoch',v_epoch,'members_total',v_total,'members_ready',v_ready,'ready',true,'already_active',false);
end
$function$;
revoke all on function public.rim_e2e_activate_scope(text, uuid) from public, anon;
grant execute on function public.rim_e2e_activate_scope(text, uuid) to authenticated;
