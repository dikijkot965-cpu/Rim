-- STAGED / NOT APPLIED. Promote to supabase/migrations only after review and controlled deployment.
-- Serializes RIN revision mutations by locking the owning message row and commits
-- the immutable revision snapshots and current-message update in one transaction.
create or replace function public.rim_rin_mutate_message_version(
  p_user_id uuid,
  p_message_id uuid,
  p_action text,
  p_content text default null,
  p_version_no integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_message public.rim_rin_messages%rowtype;
  v_target public.rim_rin_message_versions%rowtype;
  v_latest_no integer;
  v_latest_content text;
  v_next_no integer;
begin
  if p_user_id is null or p_message_id is null then
    raise exception using errcode = '22023', message = 'message_id_and_user_required';
  end if;

  select * into v_message
  from public.rim_rin_messages
  where id = p_message_id and user_id = p_user_id
  for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'message_not_found';
  end if;

  select version_no, content into v_latest_no, v_latest_content
  from public.rim_rin_message_versions
  where message_id = p_message_id and user_id = p_user_id
  order by version_no desc
  limit 1;

  if p_action = 'edit' then
    if p_content is null or length(btrim(p_content)) = 0 or length(btrim(p_content)) > 12000 then
      raise exception using errcode = '22023', message = 'message_id_and_valid_content_required';
    end if;
    if v_latest_no is null or v_latest_content is distinct from v_message.content then
      v_next_no := coalesce(v_latest_no, 0) + 1;
      insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
      values (p_message_id, p_user_id, v_next_no, v_message.content);
    else
      v_next_no := v_latest_no;
    end if;
    v_next_no := v_next_no + 1;
    insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
    values (p_message_id, p_user_id, v_next_no, btrim(p_content));
    update public.rim_rin_messages set content = btrim(p_content)
    where id = p_message_id and user_id = p_user_id
    returning * into v_message;
    return jsonb_build_object('message', jsonb_build_object('id', v_message.id, 'role', v_message.role, 'content', v_message.content, 'created_at', v_message.created_at));
  elsif p_action = 'restore' then
    if p_version_no is null or p_version_no < 1 then
      raise exception using errcode = '22023', message = 'message_id_and_version_required';
    end if;
    select * into v_target
    from public.rim_rin_message_versions
    where message_id = p_message_id and user_id = p_user_id and version_no = p_version_no;
    if not found then
      raise exception using errcode = 'P0002', message = 'message_version_not_found';
    end if;
    if v_target.content is distinct from v_message.content then
      if v_latest_no is null or v_latest_content is distinct from v_message.content then
        v_next_no := coalesce(v_latest_no, 0) + 1;
        insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
        values (p_message_id, p_user_id, v_next_no, v_message.content);
      end if;
      update public.rim_rin_messages set content = v_target.content
      where id = p_message_id and user_id = p_user_id
      returning * into v_message;
    end if;
    return jsonb_build_object('message', jsonb_build_object('id', v_message.id, 'role', v_message.role, 'content', v_message.content, 'created_at', v_message.created_at));
  else
    raise exception using errcode = '22023', message = 'unsupported_message_version_action';
  end if;
end;
$function$;

revoke all on function public.rim_rin_mutate_message_version(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.rim_rin_mutate_message_version(uuid, uuid, text, text, integer) to service_role;
