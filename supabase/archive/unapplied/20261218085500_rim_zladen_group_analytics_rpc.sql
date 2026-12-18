create or replace function public.rim_zladen_get_group_analytics(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, auth
as $function$
declare
  v_actor uuid := auth.uid();
  v_bot_id uuid;
  v_creator uuid;
  v_type text;
  v_e2e text;
  v_role text;
begin
  if v_actor is null then
    raise exception using errcode='28000', message='Authentication required';
  end if;

  select type,created_by,e2e_mode
    into v_type,v_creator,v_e2e
  from public.conversations
  where id=p_conversation_id;

  if not found or v_type<>'group' then
    raise exception using errcode='22023', message='A group conversation is required';
  end if;
  if v_e2e in ('required','pending') then
    raise exception using errcode='42501', message='Analytics are unavailable for E2E-protected groups';
  end if;

  select role into v_role
  from public.conversation_members
  where conversation_id=p_conversation_id and user_id=v_actor;

  if v_creator is distinct from v_actor and coalesce(v_role,'') not in ('owner','admin') then
    raise exception using errcode='42501', message='Only group owners and administrators can view analytics';
  end if;

  select bot_user_id into v_bot_id
  from public.rim_system_bot_registry
  where bot_key='zladen' and is_active=true
  limit 1;

  return jsonb_build_object(
    'generated_at',now(),
    'member_count',coalesce((
      select count(*) from public.conversation_members
      where conversation_id=p_conversation_id and user_id is distinct from v_bot_id
    ),0),
    'message_count',coalesce((
      select sum(message_count) from public.rim_zladen_chat_member_stats
      where conversation_id=p_conversation_id and user_id is distinct from v_bot_id
    ),0),
    'active_members_7d',coalesce((
      select count(*) from public.rim_zladen_chat_member_stats
      where conversation_id=p_conversation_id and user_id is distinct from v_bot_id
        and last_message_at >= now()-interval '7 days'
    ),0),
    'active_warnings',coalesce((
      select count(*) from public.rim_zladen_warnings
      where conversation_id=p_conversation_id and active=true
    ),0),
    'active_mutes',coalesce((
      select count(*) from public.rim_zladen_mutes
      where conversation_id=p_conversation_id and expires_at>now()
    ),0),
    'active_bans',coalesce((
      select count(*) from public.rim_zladen_bans
      where conversation_id=p_conversation_id
    ),0),
    'moderation_actions',coalesce((
      select count(*) from public.rim_zladen_audit
      where conversation_id=p_conversation_id
    ),0),
    'top_members',coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id',t.user_id,
        'username',t.username,
        'display_name',t.display_name,
        'message_count',t.message_count,
        'last_message_at',t.last_message_at
      ) order by t.message_count desc,t.last_message_at desc)
      from (
        select s.user_id,p.username,
          coalesce(nullif(p.display_name,''),p.username,'Участник') as display_name,
          s.message_count,s.last_message_at
        from public.rim_zladen_chat_member_stats s
        left join public.profiles p on p.id=s.user_id
        where s.conversation_id=p_conversation_id and s.user_id is distinct from v_bot_id
        order by s.message_count desc,s.last_message_at desc
        limit 5
      ) t
    ),'[]'::jsonb),
    'recent_actions',coalesce((
      select jsonb_agg(jsonb_build_object(
        'action',a.action,
        'actor_id',a.actor_id,
        'target_user_id',a.target_user_id,
        'created_at',a.created_at
      ) order by a.created_at desc)
      from (
        select action,actor_id,target_user_id,created_at
        from public.rim_zladen_audit
        where conversation_id=p_conversation_id
        order by created_at desc
        limit 8
      ) a
    ),'[]'::jsonb)
  );
end;
$function$;

revoke all on function public.rim_zladen_get_group_analytics(uuid) from public,anon;
grant execute on function public.rim_zladen_get_group_analytics(uuid) to authenticated;
comment on function public.rim_zladen_get_group_analytics(uuid) is
  'Returns group activity and moderation analytics only to the group owner or administrators; E2E-protected groups are excluded.';
