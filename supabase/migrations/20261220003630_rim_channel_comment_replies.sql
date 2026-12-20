-- Threaded replies for channel post comments; existing comments remain top-level.
alter table public.channel_post_comments
  add column if not exists reply_to_comment_id uuid
  references public.channel_post_comments(id) on delete set null;

create index if not exists channel_post_comments_reply_idx
  on public.channel_post_comments(reply_to_comment_id)
  where reply_to_comment_id is not null;

create or replace function public.rim_channel_comment_reply_guard()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  v_parent_post_id uuid;
  v_would_cycle boolean := false;
begin
  if new.reply_to_comment_id is null then
    return new;
  end if;
  if new.id is not null and new.reply_to_comment_id = new.id then
    raise exception 'channel_comment_cannot_reply_to_self' using errcode = '22023';
  end if;
  select post_id into v_parent_post_id
  from public.channel_post_comments
  where id = new.reply_to_comment_id;
  if not found or v_parent_post_id is distinct from new.post_id then
    raise exception 'channel_comment_reply_must_target_same_post' using errcode = '23514';
  end if;

  -- A reply may target only an ancestor-free node in the same post. UNION
  -- deduplicates visited rows so even pre-existing malformed cycles terminate.
  if new.id is not null then
    with recursive parent_chain(comment_id, reply_to_comment_id) as (
      select id, reply_to_comment_id
      from public.channel_post_comments
      where id = new.reply_to_comment_id
      union
      select parent.id, parent.reply_to_comment_id
      from public.channel_post_comments parent
      join parent_chain chain on parent.id = chain.reply_to_comment_id
    )
    select exists (
      select 1 from parent_chain where comment_id = new.id
    ) into v_would_cycle;

    if v_would_cycle then
      raise exception 'channel_comment_reply_cycle_not_allowed' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists rim_channel_comment_reply_guard on public.channel_post_comments;
create trigger rim_channel_comment_reply_guard
before insert or update of reply_to_comment_id, post_id
on public.channel_post_comments
for each row execute function public.rim_channel_comment_reply_guard();
