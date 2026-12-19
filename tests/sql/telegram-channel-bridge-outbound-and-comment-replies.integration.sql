\set ON_ERROR_STOP on
create extension if not exists pgcrypto;
create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end
$$;

create table public.channels (
  id uuid primary key,
  owner_id uuid not null,
  e2e_mode text not null default 'off'
);
create table public.channel_posts (
  id uuid primary key,
  channel_id uuid not null references public.channels(id),
  author_id uuid not null,
  body text not null,
  image_path text
);
create table public.rim_telegram_channel_bridges (
  id uuid primary key,
  owner_id uuid not null,
  telegram_chat_id bigint not null,
  rim_channel_id uuid not null references public.channels(id),
  is_active boolean not null default true,
  sync_edits boolean not null default true,
  include_source_link boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.channel_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  channel_id uuid not null,
  author_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);

\i supabase/migrations/20261220003600_rim_telegram_channel_bridge_bidirectional.sql
\i supabase/migrations/20261220003630_rim_channel_comment_replies.sql

insert into public.channels(id, owner_id, e2e_mode) values
  ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','off'),
  ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','required'),
  ('00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000099','off');

insert into public.rim_telegram_channel_bridges(id, owner_id, telegram_chat_id, rim_channel_id) values
  ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',-1000000000001,'00000000-0000-0000-0000-000000000001'),
  ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',-1000000000002,'00000000-0000-0000-0000-000000000002'),
  ('20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',-1000000000003,'00000000-0000-0000-0000-000000000003');

insert into public.channel_posts(id, channel_id, author_id, body) values
  ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner post'),
  ('30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','retry post'),
  ('30000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','e2e post');

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.rim_telegram_bridge_outbound_deliveries'::regclass) then
    raise exception 'outbound_delivery_rls_not_enabled';
  end if;
  if has_table_privilege('anon', 'public.rim_telegram_bridge_outbound_deliveries', 'SELECT')
     or has_table_privilege('authenticated', 'public.rim_telegram_bridge_outbound_deliveries', 'SELECT') then
    raise exception 'outbound_delivery_table_exposed_to_api_roles';
  end if;
  if has_function_privilege('anon', 'public.rim_telegram_bridge_claim_outbound(uuid,uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.rim_telegram_bridge_claim_outbound(uuid,uuid)', 'EXECUTE') then
    raise exception 'outbound_claim_rpc_exposed_to_api_roles';
  end if;
end
$$;

set role service_role;
do $$
begin
  if not public.rim_telegram_bridge_claim_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'
  ) then raise exception 'first_outbound_claim_failed'; end if;

  if public.rim_telegram_bridge_claim_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'
  ) then raise exception 'duplicate_pending_claim_was_not_blocked'; end if;

  if not public.rim_telegram_bridge_finish_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',true,101,null
  ) then raise exception 'outbound_success_ack_failed'; end if;

  if public.rim_telegram_bridge_claim_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001'
  ) then raise exception 'completed_delivery_was_reclaimed'; end if;

  if not public.rim_telegram_bridge_claim_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002'
  ) then raise exception 'retry_claim_failed'; end if;

  if not public.rim_telegram_bridge_finish_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002',false,null,'temporary failure'
  ) then raise exception 'outbound_failure_ack_failed'; end if;

  if not public.rim_telegram_bridge_claim_outbound(
    '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002'
  ) then raise exception 'failed_delivery_retry_was_not_reclaimed'; end if;

  begin
    perform public.rim_telegram_bridge_claim_outbound(
      '20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000003'
    );
    raise exception 'cross_channel_post_claim_was_accepted';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.rim_telegram_bridge_claim_outbound(
      '20000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000003'
    );
    raise exception 'e2e_channel_claim_was_accepted';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.rim_telegram_bridge_claim_outbound(
      '20000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000001'
    );
    raise exception 'stale_owner_mapping_claim_was_accepted';
  exception when insufficient_privilege then null;
  end;
end
$$;
reset role;

insert into public.channel_post_comments(id, post_id, channel_id, author_id, body) values
  ('40000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','parent');

insert into public.channel_post_comments(id, post_id, channel_id, author_id, body, reply_to_comment_id) values
  ('40000000-0000-0000-0000-000000000002','50000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','same-post reply','40000000-0000-0000-0000-000000000001');

do $$
begin
  begin
    insert into public.channel_post_comments(id, post_id, channel_id, author_id, body, reply_to_comment_id)
    values ('40000000-0000-0000-0000-000000000003','50000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','cross-post reply','40000000-0000-0000-0000-000000000001');
    raise exception 'cross_post_comment_reply_was_accepted';
  exception when check_violation then null;
  end;

  begin
    update public.channel_post_comments set reply_to_comment_id = id
    where id = '40000000-0000-0000-0000-000000000001';
    raise exception 'self_comment_reply_was_accepted';
  exception when invalid_parameter_value then null;
  end;
end
$$;

delete from public.channel_post_comments where id = '40000000-0000-0000-0000-000000000001';
do $$
begin
  if (select reply_to_comment_id from public.channel_post_comments where id = '40000000-0000-0000-0000-000000000002') is not null then
    raise exception 'deleted_parent_reference_not_cleared';
  end if;
end
$$;

select 'telegram_outbound_and_comment_reply_integration_ok' as result;
