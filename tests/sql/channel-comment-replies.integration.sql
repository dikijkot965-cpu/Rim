\set ON_ERROR_STOP on

-- Minimal PostgreSQL 17 fixture for the additive channel comment-reply migration.
create table public.channel_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null,
  author_id uuid,
  body text not null default ''
);

\ir ../../supabase/migrations/20261220003630_rim_channel_comment_replies.sql

do $$
declare
  post_one uuid := gen_random_uuid();
  post_two uuid := gen_random_uuid();
  root_comment uuid;
  child_comment uuid;
  grandchild_comment uuid;
begin
  insert into public.channel_post_comments(post_id, body)
  values (post_one, 'root')
  returning id into root_comment;

  insert into public.channel_post_comments(post_id, reply_to_comment_id, body)
  values (post_one, root_comment, 'child')
  returning id into child_comment;

  insert into public.channel_post_comments(post_id, reply_to_comment_id, body)
  values (post_one, child_comment, 'grandchild')
  returning id into grandchild_comment;

  -- A reply cannot point to a comment belonging to another post.
  begin
    insert into public.channel_post_comments(post_id, reply_to_comment_id, body)
    values (post_two, root_comment, 'cross-post');
    raise exception 'expected cross-post reply to be rejected';
  exception when check_violation then
    null;
  end;

  -- A comment cannot reply to itself.
  begin
    update public.channel_post_comments
    set reply_to_comment_id = root_comment
    where id = root_comment;
    raise exception 'expected self-reply to be rejected';
  exception when sqlstate '22023' then
    null;
  end;

  -- A longer ancestor cycle must also be rejected.
  begin
    update public.channel_post_comments
    set reply_to_comment_id = child_comment
    where id = root_comment;
    raise exception 'expected cyclic reply to be rejected';
  exception when check_violation then
    null;
  end;

  -- Deleting a parent detaches replies instead of deleting the child.
  delete from public.channel_post_comments where id = root_comment;
  if not exists (
    select 1 from public.channel_post_comments
    where id = child_comment and reply_to_comment_id is null
  ) then
    raise exception 'expected ON DELETE SET NULL to preserve and detach child comment';
  end if;
  if not exists (
    select 1 from public.channel_post_comments
    where id = grandchild_comment and reply_to_comment_id = child_comment
  ) then
    raise exception 'expected grandchild reply chain to remain intact';
  end if;
end;
$$;

select 'channel comment reply invariants: ok' as result;
