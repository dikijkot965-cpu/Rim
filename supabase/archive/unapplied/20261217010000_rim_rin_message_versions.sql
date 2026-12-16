-- RIN message revisions are immutable snapshots. Only the server-side service role
-- can read or mutate this table; clients must go through the authenticated Edge Function.
create table if not exists public.rim_rin_message_versions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.rim_rin_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  version_no integer not null check (version_no > 0),
  content text not null,
  created_at timestamptz not null default now(),
  constraint rim_rin_message_versions_message_version_key unique (message_id, version_no)
);

create index if not exists rim_rin_message_versions_owner_message_idx
  on public.rim_rin_message_versions (user_id, message_id, version_no);

alter table public.rim_rin_message_versions enable row level security;
revoke all on table public.rim_rin_message_versions from public, anon, authenticated;
grant select, insert, update, delete on table public.rim_rin_message_versions to service_role;

create or replace function public.rim_rin_edit_message(
  p_user_id uuid,
  p_message_id uuid,
  p_content text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_message public.rim_rin_messages%rowtype;
  latest_version integer;
  latest_content text;
begin
  if p_content is null or length(btrim(p_content)) = 0 or length(p_content) > 12000 then
    raise exception 'invalid_message_content';
  end if;

  select * into current_message
  from public.rim_rin_messages
  where id = p_message_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'message_not_found';
  end if;

  select version_no, content into latest_version, latest_content
  from public.rim_rin_message_versions
  where message_id = p_message_id and user_id = p_user_id
  order by version_no desc
  limit 1;

  if latest_version is null then
    insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
    values (p_message_id, p_user_id, 1, current_message.content);
    latest_version := 1;
  elsif latest_content is distinct from current_message.content then
    latest_version := latest_version + 1;
    insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
    values (p_message_id, p_user_id, latest_version, current_message.content);
  end if;

  update public.rim_rin_messages
  set content = p_content
  where id = p_message_id and user_id = p_user_id;

  latest_version := latest_version + 1;
  insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
  values (p_message_id, p_user_id, latest_version, p_content);

  return jsonb_build_object(
    'message', jsonb_build_object(
      'id', current_message.id,
      'role', current_message.role,
      'content', p_content
    )
  );
end;
$$;

create or replace function public.rim_rin_restore_message_version(
  p_user_id uuid,
  p_message_id uuid,
  p_version_no integer
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_message public.rim_rin_messages%rowtype;
  target_content text;
  latest_version integer;
  latest_content text;
begin
  select * into current_message
  from public.rim_rin_messages
  where id = p_message_id and user_id = p_user_id
  for update;

  if not found then
    raise exception 'message_not_found';
  end if;

  select content into target_content
  from public.rim_rin_message_versions
  where message_id = p_message_id and user_id = p_user_id and version_no = p_version_no;

  if not found then
    raise exception 'message_version_not_found';
  end if;

  if target_content is distinct from current_message.content then
    select version_no, content into latest_version, latest_content
    from public.rim_rin_message_versions
    where message_id = p_message_id and user_id = p_user_id
    order by version_no desc
    limit 1;

    if latest_version is null or latest_content is distinct from current_message.content then
      insert into public.rim_rin_message_versions(message_id, user_id, version_no, content)
      values (p_message_id, p_user_id, coalesce(latest_version, 0) + 1, current_message.content);
    end if;

    update public.rim_rin_messages
    set content = target_content
    where id = p_message_id and user_id = p_user_id;
  end if;

  return jsonb_build_object(
    'message', jsonb_build_object(
      'id', current_message.id,
      'role', current_message.role,
      'content', target_content
    )
  );
end;
$$;

revoke all on function public.rim_rin_edit_message(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.rim_rin_restore_message_version(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.rim_rin_edit_message(uuid, uuid, text) to service_role;
grant execute on function public.rim_rin_restore_message_version(uuid, uuid, integer) to service_role;
