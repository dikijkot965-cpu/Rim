-- Iteration 190: keep old clients working while new clients request secret scopes.
-- The implementation stays SECURITY INVOKER and all entrypoints remain authenticated-only.

alter function public.rim_create_group_chat(text, uuid[], boolean, text, boolean)
  rename to rim_create_group_chat_v2;
alter function public.rim_create_channel(text, text, text, boolean, text, boolean)
  rename to rim_create_channel_v2;

revoke all on function public.rim_create_group_chat_v2(text, uuid[], boolean, text, boolean) from public, anon;
grant execute on function public.rim_create_group_chat_v2(text, uuid[], boolean, text, boolean) to authenticated;
revoke all on function public.rim_create_channel_v2(text, text, text, boolean, text, boolean) from public, anon;
grant execute on function public.rim_create_channel_v2(text, text, text, boolean, text, boolean) to authenticated;

create function public.rim_create_group_chat(
  p_title text,
  p_invited_users uuid[],
  p_is_private boolean,
  p_avatar_path text,
  p_e2e_enabled boolean
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select public.rim_create_group_chat_v2(
    p_title, p_invited_users, p_is_private, p_avatar_path, p_e2e_enabled
  );
$$;

create function public.rim_create_group_chat(
  p_title text,
  p_invited_users uuid[] default array[]::uuid[],
  p_is_private boolean default true,
  p_avatar_path text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select public.rim_create_group_chat_v2(
    p_title, p_invited_users, p_is_private, p_avatar_path, false
  );
$$;

create function public.rim_create_channel(
  p_title text,
  p_description text,
  p_username text,
  p_is_public boolean,
  p_avatar_path text,
  p_e2e_enabled boolean
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select public.rim_create_channel_v2(
    p_title, p_description, p_username, p_is_public, p_avatar_path, p_e2e_enabled
  );
$$;

create function public.rim_create_channel(
  p_title text,
  p_description text default '',
  p_username text default null,
  p_is_public boolean default true,
  p_avatar_path text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $$
  select public.rim_create_channel_v2(
    p_title, p_description, p_username, p_is_public, p_avatar_path, false
  );
$$;

revoke all on function public.rim_create_group_chat(text, uuid[], boolean, text, boolean) from public, anon;
grant execute on function public.rim_create_group_chat(text, uuid[], boolean, text, boolean) to authenticated;
revoke all on function public.rim_create_group_chat(text, uuid[], boolean, text) from public, anon;
grant execute on function public.rim_create_group_chat(text, uuid[], boolean, text) to authenticated;

revoke all on function public.rim_create_channel(text, text, text, boolean, text, boolean) from public, anon;
grant execute on function public.rim_create_channel(text, text, text, boolean, text, boolean) to authenticated;
revoke all on function public.rim_create_channel(text, text, text, boolean, text) from public, anon;
grant execute on function public.rim_create_channel(text, text, text, boolean, text) to authenticated;

comment on function public.rim_create_group_chat(text, uuid[], boolean, text, boolean) is
  'Current atomic group creation RPC. p_e2e_enabled=true creates a private E2E-required group.';
comment on function public.rim_create_group_chat(text, uuid[], boolean, text) is
  'Backward-compatible atomic plaintext group creation RPC for older RIM clients.';
comment on function public.rim_create_channel(text, text, text, boolean, text, boolean) is
  'Current atomic channel creation RPC. p_e2e_enabled=true creates a private E2E-required channel.';
comment on function public.rim_create_channel(text, text, text, boolean, text) is
  'Backward-compatible atomic non-E2E channel creation RPC for older RIM clients.';
