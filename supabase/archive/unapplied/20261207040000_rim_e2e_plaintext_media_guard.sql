-- Staged security hardening: plaintext attachments, voice and Storage objects
-- are not supported in E2E-required or pending scopes. Do not apply until the
-- PostgreSQL 17 integration suite and production schema review are approved.
--
-- Historical messages/reactions in pending scopes are retained unchanged.
-- Installing the quarantine guards must not require deleting or relabelling
-- those rows. They remain plaintext history, cannot receive new plaintext
-- writes, and cannot be promoted to required E2E until explicitly reconciled.
-- Invalid required-scope rows and unsupported plaintext side tables still
-- fail the preflight.
do $e2e_plaintext_media_preflight$
declare
  v_pending_messages bigint;
  v_pending_message_reactions bigint;
  v_invalid_required_messages bigint;
  v_e2e_attachments bigint;
  v_e2e_voice bigint;
  v_required_message_reactions bigint;
  v_e2e_chat_polls bigint;
  v_e2e_chat_poll_options bigint;
  v_e2e_chat_poll_votes bigint;
  v_pending_channel_posts bigint;
  v_invalid_required_channel_posts bigint;
  v_e2e_channel_polls bigint;
  v_e2e_channel_poll_votes bigint;
  v_e2e_channel_reactions bigint;
  v_e2e_channel_comments bigint;
  v_e2e_channel_scheduled_posts bigint;
  v_e2e_wallpapers bigint;
begin
  select count(*) into v_pending_messages
  from public.chat_messages m
  join public.conversations c on c.id = m.conversation_id
  where c.e2e_mode = 'pending';

  select count(*) into v_pending_message_reactions
  from public.message_reactions r
  join public.chat_messages m on m.id = r.message_id
  join public.conversations c on c.id = m.conversation_id
  where c.e2e_mode = 'pending';

  select count(*) into v_invalid_required_messages
  from public.chat_messages m
  join public.conversations c on c.id = m.conversation_id
  where c.e2e_mode = 'required'
    and (
      coalesce(m.body, '') <> ''
      or m.encryption_version is distinct from 1
      or m.encrypted_payload is null
      or m.image_path is not null
      or m.sticker_id is not null
      or m.topic_id is not null
      or m.reply_to_message_id is not null
      or m.forwarded_from_user_id is not null
      or m.forwarded_from_message_id is not null
      or coalesce(m.forwarded_hide_sender, false)
    );

  select count(*) into v_e2e_attachments
  from public.chat_message_attachments a
  join public.chat_messages m on m.id = a.message_id
  join public.conversations c on c.id = m.conversation_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_voice
  from public.chat_voice_messages v
  join public.conversations c on c.id = v.conversation_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_required_message_reactions
  from public.message_reactions r
  join public.chat_messages m on m.id = r.message_id
  join public.conversations c on c.id = m.conversation_id
  where c.e2e_mode = 'required';

  select count(*) into v_e2e_chat_polls
  from public.chat_polls p
  join public.conversations c on c.id = p.conversation_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_chat_poll_options
  from public.chat_poll_options o
  join public.chat_polls p on p.id = o.poll_id
  join public.conversations c on c.id = p.conversation_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_chat_poll_votes
  from public.chat_poll_votes v
  join public.chat_polls p on p.id = v.poll_id
  join public.conversations c on c.id = p.conversation_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_pending_channel_posts
  from public.channel_posts p
  join public.channels c on c.id = p.channel_id
  where c.e2e_mode = 'pending';

  select count(*) into v_invalid_required_channel_posts
  from public.channel_posts p
  join public.channels c on c.id = p.channel_id
  where c.e2e_mode = 'required'
    and (
      coalesce(p.body, '') <> ''
      or p.encryption_version is distinct from 1
      or p.encrypted_payload is null
      or p.image_path is not null
    );

  select count(*) into v_e2e_channel_polls
  from public.channel_polls p
  join public.channels c on c.id = p.channel_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_channel_poll_votes
  from public.channel_poll_votes v
  join public.channel_polls p on p.id = v.poll_id
  join public.channels c on c.id = p.channel_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_channel_reactions
  from public.channel_reactions r
  join public.channel_posts p on p.id = r.post_id
  join public.channels c on c.id = p.channel_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_channel_comments
  from public.channel_post_comments r
  join public.channel_posts p on p.id = r.post_id
  join public.channels c on c.id = p.channel_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_channel_scheduled_posts
  from public.channel_scheduled_posts s
  join public.channels c on c.id = s.channel_id
  where c.e2e_mode in ('pending', 'required');

  select count(*) into v_e2e_wallpapers
  from public.channel_wallpapers w
  join public.channels c on c.id = w.channel_id
  where c.e2e_mode in ('pending', 'required');

  raise notice
    'e2e_pending_history_quarantined: pending_messages=%, pending_message_reactions=%; rows are retained unchanged and activation remains blocked until reconciliation',
    v_pending_messages,
    v_pending_message_reactions;

  if v_invalid_required_messages > 0
     or v_e2e_attachments > 0
     or v_e2e_voice > 0
     or v_required_message_reactions > 0
     or v_e2e_chat_polls > 0
     or v_e2e_chat_poll_options > 0
     or v_e2e_chat_poll_votes > 0
     or v_pending_channel_posts > 0
     or v_invalid_required_channel_posts > 0
     or v_e2e_channel_polls > 0
     or v_e2e_channel_poll_votes > 0
     or v_e2e_channel_reactions > 0
     or v_e2e_channel_comments > 0
     or v_e2e_channel_scheduled_posts > 0
     or v_e2e_wallpapers > 0 then
    raise exception 'e2e_plaintext_media_preflight_failed'
      using errcode = '23514',
        detail = pg_catalog.format(
          'pending_messages=%s, pending_message_reactions=%s, invalid_required_messages=%s, attachments=%s, voice=%s, required_message_reactions=%s, chat_polls=%s, chat_poll_options=%s, chat_poll_votes=%s, pending_channel_posts=%s, invalid_required_channel_posts=%s, channel_polls=%s, poll_votes=%s, reactions=%s, comments=%s, scheduled_posts=%s, wallpapers=%s',
          v_pending_messages,
          v_pending_message_reactions,
          v_invalid_required_messages,
          v_e2e_attachments,
          v_e2e_voice,
          v_required_message_reactions,
          v_e2e_chat_polls,
          v_e2e_chat_poll_options,
          v_e2e_chat_poll_votes,
          v_pending_channel_posts,
          v_invalid_required_channel_posts,
          v_e2e_channel_polls,
          v_e2e_channel_poll_votes,
          v_e2e_channel_reactions,
          v_e2e_channel_comments,
          v_e2e_channel_scheduled_posts,
          v_e2e_wallpapers
        );
  end if;
end;
$e2e_plaintext_media_preflight$;

create or replace function private.rim_chat_plaintext_media_scope_allowed(
  p_scope_type text,
  p_scope_id uuid
)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  v_mode text;
  v_is_secret boolean := false;
begin
  if p_scope_id is null then
    return false;
  end if;

  if p_scope_type = 'conversation' then
    select coalesce(c.e2e_mode, 'off'), coalesce(c.is_secret, false)
      into v_mode, v_is_secret
    from public.conversations c
    where c.id = p_scope_id
    for share;

    if not found then
      return false;
    end if;

    return v_mode = 'off' and not v_is_secret;
  elsif p_scope_type = 'channel' then
    select coalesce(c.e2e_mode, 'off')
      into v_mode
    from public.channels c
    where c.id = p_scope_id
    for share;

    if not found then
      return false;
    end if;

    return v_mode = 'off';
  end if;

  return false;
end;
$function$;

-- Storage RLS calls this function for every upload into chat-files. Make it
-- VOLATILE because the helper takes a row-level SHARE lock; this serializes an
-- upload with a concurrent transition of the conversation/channel into E2E.

drop policy if exists rim_e2e_chat_files_conversation_member_read on storage.objects;
create policy rim_e2e_chat_files_conversation_member_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'chat-files'
    and coalesce(array_length(storage.foldername(objects.name) || storage.filename(objects.name), 1), 0) = 4
    and (storage.foldername(objects.name) || storage.filename(objects.name))[3] = 'e2e'
    and (storage.foldername(objects.name) || storage.filename(objects.name))[4] ~ '^[A-Za-z0-9_-]{1,90}[.]bin$'
    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = ((storage.foldername(objects.name) || storage.filename(objects.name))[2])::uuid
        and cm.user_id = (select auth.uid())
    )
  );

create or replace function private.rim_chat_media_upload_allowed(p_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  parts text[];
  ext text;
  allow_images boolean := true;
  allow_videos boolean := true;
  v_channel_id uuid;
  v_conversation_id uuid;
  v_mode text;
begin
  if p_name is null or btrim(p_name) = '' then
    return false;
  end if;

  parts := string_to_array(p_name, '/');
  if exists (
    select 1
    from unnest(parts) as path_parts(segment)
    where segment = ''
  ) then
    return false;
  end if;

  if coalesce(array_length(parts, 1), 0) < 2 then
    return false;
  end if;

  if coalesce(parts[1], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 3 then
      return false;
    end if;

    begin
      v_channel_id := parts[2]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  if coalesce(parts[2], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 4 then
      return false;
    end if;

    begin
      v_channel_id := parts[3]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  begin
    v_conversation_id := parts[2]::uuid;
  exception when others then
    -- Non-UUID second folders are personal namespaces, not conversation paths.
    return true;
  end;

  -- A conversation folder is never itself a valid file object.
  if coalesce(array_length(parts, 1), 0) < 3 then
    return false;
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    -- Only opaque .bin objects in the dedicated e2e/ namespace are allowed
    -- for a conversation whose E2E mode is required. The descriptor and content key are
    -- transported inside the Signal-authenticated message.
    if coalesce(array_length(parts, 1), 0) = 4
       and coalesce(parts[3], '') = 'e2e'
       and coalesce(parts[4], '') ~ '^[A-Za-z0-9_-]{1,90}\.bin$' then
      select coalesce(c.e2e_mode, 'off')
        into v_mode
      from public.conversations c
      where c.id = v_conversation_id
      for share;
      return found and v_mode = 'required';
    end if;
    return false;
  end if;

  ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
  if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
    select coalesce(c.images_enabled, true)
      into allow_images
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_images, true);
  elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
    select coalesce(c.videos_enabled, true)
      into allow_videos
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_videos, true);
  end if;

  -- Audio, documents and every other legacy media type are also plaintext.
  return true;
end;
$function$;

create or replace function private.rim_guard_e2e_channel_plaintext_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_channel_id uuid;
  v_old_channel_id uuid;
  v_lock_channel_id uuid;
  v_is_public boolean;
  v_e2e_mode text;
  v_old_e2e_mode text;
begin
  if tg_table_name = 'channel_poll_votes' then
    select p.channel_id into v_channel_id
    from public.channel_polls p where p.id = new.poll_id;
  elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
    select p.channel_id into v_channel_id
    from public.channel_posts p where p.id = new.post_id;
  else
    v_channel_id := new.channel_id;
  end if;

  if v_channel_id is null then
    raise exception 'e2e_channel_plaintext_parent_not_found' using errcode = '23503';
  end if;

  if tg_table_name = 'channel_post_comments' then
    if new.channel_id is distinct from v_channel_id then
      raise exception 'channel_comment_parent_mismatch' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if tg_table_name = 'channel_poll_votes' then
      select p.channel_id into v_old_channel_id
      from public.channel_polls p where p.id = old.poll_id;
    elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
      select p.channel_id into v_old_channel_id
      from public.channel_posts p where p.id = old.post_id;
    else
      v_old_channel_id := old.channel_id;
    end if;
  end if;

  -- Lock old/new channel rows in stable order. This serializes content writes
  -- with E2E mode changes and avoids opposite-direction move deadlocks.
  for v_lock_channel_id in
    select distinct ids.id
    from unnest(array[v_channel_id, v_old_channel_id]) as ids(id)
    where ids.id is not null
    order by ids.id
  loop
    perform 1 from public.channels c where c.id = v_lock_channel_id for share;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
  end loop;

  if v_old_channel_id is not null and v_old_channel_id is distinct from v_channel_id then
    select coalesce(c.e2e_mode, 'off') into v_old_e2e_mode
    from public.channels c where c.id = v_old_channel_id;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
    if v_old_e2e_mode <> 'off' then
      raise exception 'e2e_channel_scope_move_rejected' using errcode = '23514';
    end if;
  end if;

  select coalesce(c.is_public, false), coalesce(c.e2e_mode, 'off')
    into v_is_public, v_e2e_mode
  from public.channels c
  where c.id = v_channel_id;

  if not found then
    raise exception 'e2e_channel_not_found' using errcode = '23503';
  end if;

  if v_e2e_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_e2e_mode = 'required' then
    if v_is_public then
      raise exception 'public_channels_cannot_use_e2e' using errcode = '23514';
    end if;

    if tg_table_name = 'channel_posts' then
      if new.encryption_version is distinct from 1
         or new.encrypted_payload is null
         or coalesce(new.body, '') <> ''
         or new.image_path is not null then
        raise exception 'e2e_required_plaintext_channel_post_rejected' using errcode = '23514';
      end if;
    else
      raise exception 'e2e_required_plaintext_channel_write_rejected' using errcode = '23514';
    end if;
  elsif v_e2e_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_channel_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.is_public is false
     and new.e2e_mode = 'required'
     and coalesce(old.e2e_mode, 'off') <> 'required' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.id::text, 0)
    );

    if exists (
      select 1 from public.channel_posts p
      where p.channel_id = new.id
        and (
          p.encryption_version is distinct from 1
          or p.encrypted_payload is null
          or coalesce(p.body, '') <> ''
          or p.image_path is not null
        )
    ) or exists (
      select 1 from public.channel_polls p where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_reactions r
      join public.channel_posts p on p.id = r.post_id
      where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_post_comments c where c.channel_id = new.id
    ) or exists (
      select 1 from public.channel_scheduled_posts s
      where s.channel_id = new.id and s.status = 'scheduled'
    ) then
      raise exception 'e2e_channel_has_legacy_plaintext_content'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.channel_wallpapers w where w.channel_id = new.id
    ) then
      raise exception 'e2e_channel_has_plaintext_wallpaper'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_channel_plaintext_activation on public.channels;
create trigger rim_guard_e2e_channel_plaintext_activation
before update of e2e_mode on public.channels
for each row execute function private.rim_guard_e2e_channel_plaintext_activation();

revoke all on function private.rim_guard_e2e_channel_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_encrypted_message_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_mode text;
  v_is_secret boolean := false;
begin
  select coalesce(c.e2e_mode, 'off'), coalesce(c.is_secret, false)
    into v_mode, v_is_secret
  from public.conversations c
  where c.id = new.conversation_id
  for share;

  if not found then
    raise exception 'conversation_not_found' using errcode = '23503';
  end if;

  if v_is_secret and v_mode <> 'required' then
    raise exception 'secret_direct_e2e_mode_invalid' using errcode = '23514';
  end if;

  if v_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_mode = 'required' then
    if new.encryption_version is distinct from 1
       or new.encrypted_payload is null
       or coalesce(new.body, '') <> '' then
      raise exception 'e2e_required_plaintext_message_rejected' using errcode = '23514';
    end if;

    if new.image_path is not null
       or new.sticker_id is not null
       or new.topic_id is not null
       or new.reply_to_message_id is not null
       or new.forwarded_from_user_id is not null
       or new.forwarded_from_message_id is not null
       or coalesce(new.forwarded_hide_sender, false)
       or exists (
         select 1
         from public.chat_message_attachments a
         where a.message_id = new.id
       ) then
      raise exception 'e2e_required_plaintext_media_or_metadata_rejected' using errcode = '23514';
    end if;
  elsif v_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_conversation_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.e2e_mode = 'required'
     and old.e2e_mode is distinct from 'required' then
    if old.e2e_mode = 'pending'
       and exists (
         select 1 from public.chat_messages m
         where m.conversation_id = new.id
       ) then
      raise exception 'e2e_pending_conversation_has_legacy_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_messages m
      where m.conversation_id = new.id
        and (
          coalesce(m.body, '') <> ''
          or m.encryption_version is distinct from 1
          or m.encrypted_payload is null
          or m.image_path is not null
          or m.sticker_id is not null
          or m.topic_id is not null
          or m.reply_to_message_id is not null
          or m.forwarded_from_user_id is not null
          or m.forwarded_from_message_id is not null
          or coalesce(m.forwarded_hide_sender, false)
        )
    ) then
      raise exception 'e2e_conversation_has_legacy_plaintext_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_message_attachments a
      join public.chat_messages m on m.id = a.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_attachments'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_voice_messages v
      where v.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_voice'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.message_reactions r
      join public.chat_messages m on m.id = r.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_reactions'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_polls p
      where p.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_polls'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_conversation_plaintext_activation on public.conversations;
create trigger rim_guard_e2e_conversation_plaintext_activation
before update of e2e_mode on public.conversations
for each row execute function private.rim_guard_e2e_conversation_plaintext_activation();

revoke all on function private.rim_guard_e2e_conversation_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_message_reaction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'e2e_message_reaction_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_message_reaction_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_message_reaction()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_rejected' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll_child()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select p.conversation_id into v_conversation_id
  from public.chat_polls p
  where p.id = new.poll_id
  for share;

  if not found then
    raise exception 'e2e_chat_poll_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_child_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll_child()
  from public, anon, authenticated;

drop trigger if exists rim_guard_e2e_plaintext_message_reactions on public.message_reactions;
create trigger rim_guard_e2e_plaintext_message_reactions
before insert or update on public.message_reactions
for each row execute function private.rim_guard_e2e_plaintext_message_reaction();

drop trigger if exists rim_guard_e2e_plaintext_chat_polls on public.chat_polls;
create trigger rim_guard_e2e_plaintext_chat_polls
before insert or update on public.chat_polls
for each row execute function private.rim_guard_e2e_plaintext_chat_poll();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_options on public.chat_poll_options;
create trigger rim_guard_e2e_plaintext_chat_poll_options
before insert or update on public.chat_poll_options
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_votes on public.chat_poll_votes;
create trigger rim_guard_e2e_plaintext_chat_poll_votes
before insert or update on public.chat_poll_votes
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

create or replace function private.rim_guard_e2e_plaintext_attachment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id
    into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'attachment_message_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_attachment_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_plaintext_voice()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_voice_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

-- Every channel-side plaintext write path is guarded. Only encrypted text-only
-- channel posts are supported while E2E is required; polls/reactions/comments,
-- scheduled posts and wallpapers remain disabled until their payloads are E2E.
drop trigger if exists rim_guard_e2e_channel_plaintext_posts on public.channel_posts;
create trigger rim_guard_e2e_channel_plaintext_posts
before insert or update on public.channel_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_polls on public.channel_polls;
create trigger rim_guard_e2e_channel_plaintext_polls
before insert or update on public.channel_polls
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_poll_votes on public.channel_poll_votes;
create trigger rim_guard_e2e_channel_plaintext_poll_votes
before insert or update on public.channel_poll_votes
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_reactions on public.channel_reactions;
create trigger rim_guard_e2e_channel_plaintext_reactions
before insert or update on public.channel_reactions
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_comments on public.channel_post_comments;
create trigger rim_guard_e2e_channel_plaintext_comments
before insert or update on public.channel_post_comments
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_scheduled_posts on public.channel_scheduled_posts;
create trigger rim_guard_e2e_channel_plaintext_scheduled_posts
before insert or update on public.channel_scheduled_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_wallpapers on public.channel_wallpapers;
create trigger rim_guard_e2e_channel_plaintext_wallpapers
before insert or update on public.channel_wallpapers
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

drop trigger if exists rim_guard_encrypted_message_write on public.chat_messages;
create trigger rim_guard_encrypted_message_write
before insert or update of
  body,
  encryption_version,
  encrypted_payload,
  conversation_id,
  image_path,
  sticker_id,
  topic_id,
  reply_to_message_id,
  forwarded_from_user_id,
  forwarded_from_message_id,
  forwarded_hide_sender
on public.chat_messages
for each row execute function private.rim_guard_encrypted_message_write();

drop trigger if exists rim_guard_e2e_plaintext_attachment on public.chat_message_attachments;
create trigger rim_guard_e2e_plaintext_attachment
before insert or update on public.chat_message_attachments
for each row execute function private.rim_guard_e2e_plaintext_attachment();


drop trigger if exists rim_guard_e2e_plaintext_voice on public.chat_voice_messages;
create trigger rim_guard_e2e_plaintext_voice
before insert or update on public.chat_voice_messages
for each row execute function private.rim_guard_e2e_plaintext_voice();

revoke all on function private.rim_chat_plaintext_media_scope_allowed(text, uuid) from public, anon, authenticated;
revoke all on function private.rim_chat_media_upload_allowed(text) from public, anon;
grant execute on function private.rim_chat_media_upload_allowed(text) to authenticated;
revoke all on function private.rim_guard_encrypted_message_write() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_attachment() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_voice() from public, anon, authenticated;

-- Supabase upsert can take the UPDATE path when an object already exists.
drop policy if exists chat_files_update_own_folder on storage.objects;
create policy chat_files_update_own_folder
on storage.objects
for update
to authenticated
using (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
)
with check (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
);

    and exists (
      select 1
      from public.conversations c
      where c.id::text = (storage.foldername(objects.name) || storage.filename(objects.name))[2]
        and public.app_is_conversation_member(c.id)
    )
  );

create or replace function private.rim_chat_media_upload_allowed(p_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  parts text[];
  ext text;
  allow_images boolean := true;
  allow_videos boolean := true;
  v_channel_id uuid;
  v_conversation_id uuid;
  v_mode text;
begin
  if p_name is null or btrim(p_name) = '' then
    return false;
  end if;

  parts := string_to_array(p_name, '/');
  if exists (
    select 1
    from unnest(parts) as path_parts(segment)
    where segment = ''
  ) then
    return false;
  end if;

  if coalesce(array_length(parts, 1), 0) < 2 then
    return false;
  end if;

  if coalesce(parts[1], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 3 then
      return false;
    end if;

    begin
      v_channel_id := parts[2]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  if coalesce(parts[2], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 4 then
      return false;
    end if;

    begin
      v_channel_id := parts[3]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  begin
    v_conversation_id := parts[2]::uuid;
  exception when others then
    -- Non-UUID second folders are personal namespaces, not conversation paths.
    return true;
  end;

  -- A conversation folder is never itself a valid file object.
  if coalesce(array_length(parts, 1), 0) < 3 then
    return false;
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    -- Only opaque .bin objects in the dedicated e2e/ namespace are allowed
    -- for a conversation whose E2E mode is required. The descriptor and content key are
    -- transported inside the Signal-authenticated message.
    if coalesce(array_length(parts, 1), 0) = 4
       and coalesce(parts[3], '') = 'e2e'
       and coalesce(parts[4], '') ~ '^[A-Za-z0-9_-]{1,90}\.bin$' then
      select coalesce(c.e2e_mode, 'off')
        into v_mode
      from public.conversations c
      where c.id = v_conversation_id
      for share;
      return found and v_mode = 'required';
    end if;
    return false;
  end if;

  ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
  if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
    select coalesce(c.images_enabled, true)
      into allow_images
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_images, true);
  elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
    select coalesce(c.videos_enabled, true)
      into allow_videos
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_videos, true);
  end if;

  -- Audio, documents and every other legacy media type are also plaintext.
  return true;
end;
$function$;

create or replace function private.rim_guard_e2e_channel_plaintext_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_channel_id uuid;
  v_old_channel_id uuid;
  v_lock_channel_id uuid;
  v_is_public boolean;
  v_e2e_mode text;
  v_old_e2e_mode text;
begin
  if tg_table_name = 'channel_poll_votes' then
    select p.channel_id into v_channel_id
    from public.channel_polls p where p.id = new.poll_id;
  elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
    select p.channel_id into v_channel_id
    from public.channel_posts p where p.id = new.post_id;
  else
    v_channel_id := new.channel_id;
  end if;

  if v_channel_id is null then
    raise exception 'e2e_channel_plaintext_parent_not_found' using errcode = '23503';
  end if;

  if tg_table_name = 'channel_post_comments' then
    if new.channel_id is distinct from v_channel_id then
      raise exception 'channel_comment_parent_mismatch' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if tg_table_name = 'channel_poll_votes' then
      select p.channel_id into v_old_channel_id
      from public.channel_polls p where p.id = old.poll_id;
    elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
      select p.channel_id into v_old_channel_id
      from public.channel_posts p where p.id = old.post_id;
    else
      v_old_channel_id := old.channel_id;
    end if;
  end if;

  -- Lock old/new channel rows in stable order. This serializes content writes
  -- with E2E mode changes and avoids opposite-direction move deadlocks.
  for v_lock_channel_id in
    select distinct ids.id
    from unnest(array[v_channel_id, v_old_channel_id]) as ids(id)
    where ids.id is not null
    order by ids.id
  loop
    perform 1 from public.channels c where c.id = v_lock_channel_id for share;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
  end loop;

  if v_old_channel_id is not null and v_old_channel_id is distinct from v_channel_id then
    select coalesce(c.e2e_mode, 'off') into v_old_e2e_mode
    from public.channels c where c.id = v_old_channel_id;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
    if v_old_e2e_mode <> 'off' then
      raise exception 'e2e_channel_scope_move_rejected' using errcode = '23514';
    end if;
  end if;

  select coalesce(c.is_public, false), coalesce(c.e2e_mode, 'off')
    into v_is_public, v_e2e_mode
  from public.channels c
  where c.id = v_channel_id;

  if not found then
    raise exception 'e2e_channel_not_found' using errcode = '23503';
  end if;

  if v_e2e_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_e2e_mode = 'required' then
    if v_is_public then
      raise exception 'public_channels_cannot_use_e2e' using errcode = '23514';
    end if;

    if tg_table_name = 'channel_posts' then
      if new.encryption_version is distinct from 1
         or new.encrypted_payload is null
         or coalesce(new.body, '') <> ''
         or new.image_path is not null then
        raise exception 'e2e_required_plaintext_channel_post_rejected' using errcode = '23514';
      end if;
    else
      raise exception 'e2e_required_plaintext_channel_write_rejected' using errcode = '23514';
    end if;
  elsif v_e2e_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_channel_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.is_public is false
     and new.e2e_mode = 'required'
     and coalesce(old.e2e_mode, 'off') <> 'required' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.id::text, 0)
    );

    if exists (
      select 1 from public.channel_posts p
      where p.channel_id = new.id
        and (
          p.encryption_version is distinct from 1
          or p.encrypted_payload is null
          or coalesce(p.body, '') <> ''
          or p.image_path is not null
        )
    ) or exists (
      select 1 from public.channel_polls p where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_reactions r
      join public.channel_posts p on p.id = r.post_id
      where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_post_comments c where c.channel_id = new.id
    ) or exists (
      select 1 from public.channel_scheduled_posts s
      where s.channel_id = new.id and s.status = 'scheduled'
    ) then
      raise exception 'e2e_channel_has_legacy_plaintext_content'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.channel_wallpapers w where w.channel_id = new.id
    ) then
      raise exception 'e2e_channel_has_plaintext_wallpaper'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_channel_plaintext_activation on public.channels;
create trigger rim_guard_e2e_channel_plaintext_activation
before update of e2e_mode on public.channels
for each row execute function private.rim_guard_e2e_channel_plaintext_activation();

revoke all on function private.rim_guard_e2e_channel_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_encrypted_message_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_mode text;
  v_is_secret boolean := false;
begin
  select coalesce(c.e2e_mode, 'off'), coalesce(c.is_secret, false)
    into v_mode, v_is_secret
  from public.conversations c
  where c.id = new.conversation_id
  for share;

  if not found then
    raise exception 'conversation_not_found' using errcode = '23503';
  end if;

  if v_is_secret and v_mode <> 'required' then
    raise exception 'secret_direct_e2e_mode_invalid' using errcode = '23514';
  end if;

  if v_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_mode = 'required' then
    if new.encryption_version is distinct from 1
       or new.encrypted_payload is null
       or coalesce(new.body, '') <> '' then
      raise exception 'e2e_required_plaintext_message_rejected' using errcode = '23514';
    end if;

    if new.image_path is not null
       or new.sticker_id is not null
       or new.topic_id is not null
       or new.reply_to_message_id is not null
       or new.forwarded_from_user_id is not null
       or new.forwarded_from_message_id is not null
       or coalesce(new.forwarded_hide_sender, false)
       or exists (
         select 1
         from public.chat_message_attachments a
         where a.message_id = new.id
       ) then
      raise exception 'e2e_required_plaintext_media_or_metadata_rejected' using errcode = '23514';
    end if;
  elsif v_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_conversation_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.e2e_mode = 'required'
     and old.e2e_mode is distinct from 'required' then
    if old.e2e_mode = 'pending'
       and exists (
         select 1 from public.chat_messages m
         where m.conversation_id = new.id
       ) then
      raise exception 'e2e_pending_conversation_has_legacy_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_messages m
      where m.conversation_id = new.id
        and (
          coalesce(m.body, '') <> ''
          or m.encryption_version is distinct from 1
          or m.encrypted_payload is null
          or m.image_path is not null
          or m.sticker_id is not null
          or m.topic_id is not null
          or m.reply_to_message_id is not null
          or m.forwarded_from_user_id is not null
          or m.forwarded_from_message_id is not null
          or coalesce(m.forwarded_hide_sender, false)
        )
    ) then
      raise exception 'e2e_conversation_has_legacy_plaintext_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_message_attachments a
      join public.chat_messages m on m.id = a.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_attachments'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_voice_messages v
      where v.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_voice'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.message_reactions r
      join public.chat_messages m on m.id = r.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_reactions'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_polls p
      where p.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_polls'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_conversation_plaintext_activation on public.conversations;
create trigger rim_guard_e2e_conversation_plaintext_activation
before update of e2e_mode on public.conversations
for each row execute function private.rim_guard_e2e_conversation_plaintext_activation();

revoke all on function private.rim_guard_e2e_conversation_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_message_reaction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'e2e_message_reaction_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_message_reaction_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_message_reaction()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_rejected' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll_child()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select p.conversation_id into v_conversation_id
  from public.chat_polls p
  where p.id = new.poll_id
  for share;

  if not found then
    raise exception 'e2e_chat_poll_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_child_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll_child()
  from public, anon, authenticated;

drop trigger if exists rim_guard_e2e_plaintext_message_reactions on public.message_reactions;
create trigger rim_guard_e2e_plaintext_message_reactions
before insert or update on public.message_reactions
for each row execute function private.rim_guard_e2e_plaintext_message_reaction();

drop trigger if exists rim_guard_e2e_plaintext_chat_polls on public.chat_polls;
create trigger rim_guard_e2e_plaintext_chat_polls
before insert or update on public.chat_polls
for each row execute function private.rim_guard_e2e_plaintext_chat_poll();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_options on public.chat_poll_options;
create trigger rim_guard_e2e_plaintext_chat_poll_options
before insert or update on public.chat_poll_options
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_votes on public.chat_poll_votes;
create trigger rim_guard_e2e_plaintext_chat_poll_votes
before insert or update on public.chat_poll_votes
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

create or replace function private.rim_guard_e2e_plaintext_attachment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id
    into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'attachment_message_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_attachment_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_plaintext_voice()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_voice_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

-- Every channel-side plaintext write path is guarded. Only encrypted text-only
-- channel posts are supported while E2E is required; polls/reactions/comments,
-- scheduled posts and wallpapers remain disabled until their payloads are E2E.
drop trigger if exists rim_guard_e2e_channel_plaintext_posts on public.channel_posts;
create trigger rim_guard_e2e_channel_plaintext_posts
before insert or update on public.channel_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_polls on public.channel_polls;
create trigger rim_guard_e2e_channel_plaintext_polls
before insert or update on public.channel_polls
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_poll_votes on public.channel_poll_votes;
create trigger rim_guard_e2e_channel_plaintext_poll_votes
before insert or update on public.channel_poll_votes
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_reactions on public.channel_reactions;
create trigger rim_guard_e2e_channel_plaintext_reactions
before insert or update on public.channel_reactions
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_comments on public.channel_post_comments;
create trigger rim_guard_e2e_channel_plaintext_comments
before insert or update on public.channel_post_comments
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_scheduled_posts on public.channel_scheduled_posts;
create trigger rim_guard_e2e_channel_plaintext_scheduled_posts
before insert or update on public.channel_scheduled_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_wallpapers on public.channel_wallpapers;
create trigger rim_guard_e2e_channel_plaintext_wallpapers
before insert or update on public.channel_wallpapers
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

drop trigger if exists rim_guard_encrypted_message_write on public.chat_messages;
create trigger rim_guard_encrypted_message_write
before insert or update of
  body,
  encryption_version,
  encrypted_payload,
  conversation_id,
  image_path,
  sticker_id,
  topic_id,
  reply_to_message_id,
  forwarded_from_user_id,
  forwarded_from_message_id,
  forwarded_hide_sender
on public.chat_messages
for each row execute function private.rim_guard_encrypted_message_write();

drop trigger if exists rim_guard_e2e_plaintext_attachment on public.chat_message_attachments;
create trigger rim_guard_e2e_plaintext_attachment
before insert or update on public.chat_message_attachments
for each row execute function private.rim_guard_e2e_plaintext_attachment();


drop trigger if exists rim_guard_e2e_plaintext_voice on public.chat_voice_messages;
create trigger rim_guard_e2e_plaintext_voice
before insert or update on public.chat_voice_messages
for each row execute function private.rim_guard_e2e_plaintext_voice();

revoke all on function private.rim_chat_plaintext_media_scope_allowed(text, uuid) from public, anon, authenticated;
revoke all on function private.rim_chat_media_upload_allowed(text) from public, anon;
grant execute on function private.rim_chat_media_upload_allowed(text) to authenticated;
revoke all on function private.rim_guard_encrypted_message_write() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_attachment() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_voice() from public, anon, authenticated;

-- Supabase upsert can take the UPDATE path when an object already exists.
drop policy if exists chat_files_update_own_folder on storage.objects;
create policy chat_files_update_own_folder
on storage.objects
for update
to authenticated
using (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
)
with check (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
);

    and exists (
      select 1
      from public.conversation_members cm
      where cm.conversation_id = ((storage.foldername(objects.name) || storage.filename(objects.name))[2])::uuid
        and cm.user_id = (select auth.uid())
    )
  );


language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  parts text[];
  ext text;
  allow_images boolean := true;
  allow_videos boolean := true;
  v_channel_id uuid;
  v_conversation_id uuid;
  v_mode text;
begin
  if p_name is null or btrim(p_name) = '' then
    return false;
  end if;

  parts := string_to_array(p_name, '/');
  if exists (
    select 1
    from unnest(parts) as path_parts(segment)
    where segment = ''
  ) then
    return false;
  end if;

  if coalesce(array_length(parts, 1), 0) < 2 then
    return false;
  end if;

  if coalesce(parts[1], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 3 then
      return false;
    end if;

    begin
      v_channel_id := parts[2]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  if coalesce(parts[2], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 4 then
      return false;
    end if;

    begin
      v_channel_id := parts[3]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  begin
    v_conversation_id := parts[2]::uuid;
  exception when others then
    -- Non-UUID second folders are personal namespaces, not conversation paths.
    return true;
  end;

  -- A conversation folder is never itself a valid file object.
  if coalesce(array_length(parts, 1), 0) < 3 then
    return false;
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    -- Only opaque .bin objects in the dedicated e2e/ namespace are allowed
    -- for a conversation whose E2E mode is required. The descriptor and content key are
    -- transported inside the Signal-authenticated message.
    if coalesce(array_length(parts, 1), 0) = 4
       and coalesce(parts[3], '') = 'e2e'
       and coalesce(parts[4], '') ~ '^[A-Za-z0-9_-]{1,90}\.bin$' then
      select coalesce(c.e2e_mode, 'off')
        into v_mode
      from public.conversations c
      where c.id = v_conversation_id
      for share;
      return found and v_mode = 'required';
    end if;
    return false;
  end if;

  ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
  if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
    select coalesce(c.images_enabled, true)
      into allow_images
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_images, true);
  elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
    select coalesce(c.videos_enabled, true)
      into allow_videos
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_videos, true);
  end if;

  -- Audio, documents and every other legacy media type are also plaintext.
  return true;
end;
$function$;

create or replace function private.rim_guard_e2e_channel_plaintext_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_channel_id uuid;
  v_old_channel_id uuid;
  v_lock_channel_id uuid;
  v_is_public boolean;
  v_e2e_mode text;
  v_old_e2e_mode text;
begin
  if tg_table_name = 'channel_poll_votes' then
    select p.channel_id into v_channel_id
    from public.channel_polls p where p.id = new.poll_id;
  elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
    select p.channel_id into v_channel_id
    from public.channel_posts p where p.id = new.post_id;
  else
    v_channel_id := new.channel_id;
  end if;

  if v_channel_id is null then
    raise exception 'e2e_channel_plaintext_parent_not_found' using errcode = '23503';
  end if;

  if tg_table_name = 'channel_post_comments' then
    if new.channel_id is distinct from v_channel_id then
      raise exception 'channel_comment_parent_mismatch' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if tg_table_name = 'channel_poll_votes' then
      select p.channel_id into v_old_channel_id
      from public.channel_polls p where p.id = old.poll_id;
    elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
      select p.channel_id into v_old_channel_id
      from public.channel_posts p where p.id = old.post_id;
    else
      v_old_channel_id := old.channel_id;
    end if;
  end if;

  -- Lock old/new channel rows in stable order. This serializes content writes
  -- with E2E mode changes and avoids opposite-direction move deadlocks.
  for v_lock_channel_id in
    select distinct ids.id
    from unnest(array[v_channel_id, v_old_channel_id]) as ids(id)
    where ids.id is not null
    order by ids.id
  loop
    perform 1 from public.channels c where c.id = v_lock_channel_id for share;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
  end loop;

  if v_old_channel_id is not null and v_old_channel_id is distinct from v_channel_id then
    select coalesce(c.e2e_mode, 'off') into v_old_e2e_mode
    from public.channels c where c.id = v_old_channel_id;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
    if v_old_e2e_mode <> 'off' then
      raise exception 'e2e_channel_scope_move_rejected' using errcode = '23514';
    end if;
  end if;

  select coalesce(c.is_public, false), coalesce(c.e2e_mode, 'off')
    into v_is_public, v_e2e_mode
  from public.channels c
  where c.id = v_channel_id;

  if not found then
    raise exception 'e2e_channel_not_found' using errcode = '23503';
  end if;

  if v_e2e_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_e2e_mode = 'required' then
    if v_is_public then
      raise exception 'public_channels_cannot_use_e2e' using errcode = '23514';
    end if;

    if tg_table_name = 'channel_posts' then
      if new.encryption_version is distinct from 1
         or new.encrypted_payload is null
         or coalesce(new.body, '') <> ''
         or new.image_path is not null then
        raise exception 'e2e_required_plaintext_channel_post_rejected' using errcode = '23514';
      end if;
    else
      raise exception 'e2e_required_plaintext_channel_write_rejected' using errcode = '23514';
    end if;
  elsif v_e2e_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_channel_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.is_public is false
     and new.e2e_mode = 'required'
     and coalesce(old.e2e_mode, 'off') <> 'required' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.id::text, 0)
    );

    if exists (
      select 1 from public.channel_posts p
      where p.channel_id = new.id
        and (
          p.encryption_version is distinct from 1
          or p.encrypted_payload is null
          or coalesce(p.body, '') <> ''
          or p.image_path is not null
        )
    ) or exists (
      select 1 from public.channel_polls p where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_reactions r
      join public.channel_posts p on p.id = r.post_id
      where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_post_comments c where c.channel_id = new.id
    ) or exists (
      select 1 from public.channel_scheduled_posts s
      where s.channel_id = new.id and s.status = 'scheduled'
    ) then
      raise exception 'e2e_channel_has_legacy_plaintext_content'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.channel_wallpapers w where w.channel_id = new.id
    ) then
      raise exception 'e2e_channel_has_plaintext_wallpaper'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_channel_plaintext_activation on public.channels;
create trigger rim_guard_e2e_channel_plaintext_activation
before update of e2e_mode on public.channels
for each row execute function private.rim_guard_e2e_channel_plaintext_activation();

revoke all on function private.rim_guard_e2e_channel_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_encrypted_message_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_mode text;
  v_is_secret boolean := false;
begin
  select coalesce(c.e2e_mode, 'off'), coalesce(c.is_secret, false)
    into v_mode, v_is_secret
  from public.conversations c
  where c.id = new.conversation_id
  for share;

  if not found then
    raise exception 'conversation_not_found' using errcode = '23503';
  end if;

  if v_is_secret and v_mode <> 'required' then
    raise exception 'secret_direct_e2e_mode_invalid' using errcode = '23514';
  end if;

  if v_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_mode = 'required' then
    if new.encryption_version is distinct from 1
       or new.encrypted_payload is null
       or coalesce(new.body, '') <> '' then
      raise exception 'e2e_required_plaintext_message_rejected' using errcode = '23514';
    end if;

    if new.image_path is not null
       or new.sticker_id is not null
       or new.topic_id is not null
       or new.reply_to_message_id is not null
       or new.forwarded_from_user_id is not null
       or new.forwarded_from_message_id is not null
       or coalesce(new.forwarded_hide_sender, false)
       or exists (
         select 1
         from public.chat_message_attachments a
         where a.message_id = new.id
       ) then
      raise exception 'e2e_required_plaintext_media_or_metadata_rejected' using errcode = '23514';
    end if;
  elsif v_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_conversation_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.e2e_mode = 'required'
     and old.e2e_mode is distinct from 'required' then
    if old.e2e_mode = 'pending'
       and exists (
         select 1 from public.chat_messages m
         where m.conversation_id = new.id
       ) then
      raise exception 'e2e_pending_conversation_has_legacy_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_messages m
      where m.conversation_id = new.id
        and (
          coalesce(m.body, '') <> ''
          or m.encryption_version is distinct from 1
          or m.encrypted_payload is null
          or m.image_path is not null
          or m.sticker_id is not null
          or m.topic_id is not null
          or m.reply_to_message_id is not null
          or m.forwarded_from_user_id is not null
          or m.forwarded_from_message_id is not null
          or coalesce(m.forwarded_hide_sender, false)
        )
    ) then
      raise exception 'e2e_conversation_has_legacy_plaintext_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_message_attachments a
      join public.chat_messages m on m.id = a.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_attachments'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_voice_messages v
      where v.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_voice'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.message_reactions r
      join public.chat_messages m on m.id = r.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_reactions'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_polls p
      where p.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_polls'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_conversation_plaintext_activation on public.conversations;
create trigger rim_guard_e2e_conversation_plaintext_activation
before update of e2e_mode on public.conversations
for each row execute function private.rim_guard_e2e_conversation_plaintext_activation();

revoke all on function private.rim_guard_e2e_conversation_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_message_reaction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'e2e_message_reaction_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_message_reaction_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_message_reaction()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_rejected' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll_child()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select p.conversation_id into v_conversation_id
  from public.chat_polls p
  where p.id = new.poll_id
  for share;

  if not found then
    raise exception 'e2e_chat_poll_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_child_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll_child()
  from public, anon, authenticated;

drop trigger if exists rim_guard_e2e_plaintext_message_reactions on public.message_reactions;
create trigger rim_guard_e2e_plaintext_message_reactions
before insert or update on public.message_reactions
for each row execute function private.rim_guard_e2e_plaintext_message_reaction();

drop trigger if exists rim_guard_e2e_plaintext_chat_polls on public.chat_polls;
create trigger rim_guard_e2e_plaintext_chat_polls
before insert or update on public.chat_polls
for each row execute function private.rim_guard_e2e_plaintext_chat_poll();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_options on public.chat_poll_options;
create trigger rim_guard_e2e_plaintext_chat_poll_options
before insert or update on public.chat_poll_options
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_votes on public.chat_poll_votes;
create trigger rim_guard_e2e_plaintext_chat_poll_votes
before insert or update on public.chat_poll_votes
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

create or replace function private.rim_guard_e2e_plaintext_attachment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id
    into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'attachment_message_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_attachment_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_plaintext_voice()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_voice_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

-- Every channel-side plaintext write path is guarded. Only encrypted text-only
-- channel posts are supported while E2E is required; polls/reactions/comments,
-- scheduled posts and wallpapers remain disabled until their payloads are E2E.
drop trigger if exists rim_guard_e2e_channel_plaintext_posts on public.channel_posts;
create trigger rim_guard_e2e_channel_plaintext_posts
before insert or update on public.channel_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_polls on public.channel_polls;
create trigger rim_guard_e2e_channel_plaintext_polls
before insert or update on public.channel_polls
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_poll_votes on public.channel_poll_votes;
create trigger rim_guard_e2e_channel_plaintext_poll_votes
before insert or update on public.channel_poll_votes
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_reactions on public.channel_reactions;
create trigger rim_guard_e2e_channel_plaintext_reactions
before insert or update on public.channel_reactions
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_comments on public.channel_post_comments;
create trigger rim_guard_e2e_channel_plaintext_comments
before insert or update on public.channel_post_comments
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_scheduled_posts on public.channel_scheduled_posts;
create trigger rim_guard_e2e_channel_plaintext_scheduled_posts
before insert or update on public.channel_scheduled_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_wallpapers on public.channel_wallpapers;
create trigger rim_guard_e2e_channel_plaintext_wallpapers
before insert or update on public.channel_wallpapers
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

drop trigger if exists rim_guard_encrypted_message_write on public.chat_messages;
create trigger rim_guard_encrypted_message_write
before insert or update of
  body,
  encryption_version,
  encrypted_payload,
  conversation_id,
  image_path,
  sticker_id,
  topic_id,
  reply_to_message_id,
  forwarded_from_user_id,
  forwarded_from_message_id,
  forwarded_hide_sender
on public.chat_messages
for each row execute function private.rim_guard_encrypted_message_write();

drop trigger if exists rim_guard_e2e_plaintext_attachment on public.chat_message_attachments;
create trigger rim_guard_e2e_plaintext_attachment
before insert or update on public.chat_message_attachments
for each row execute function private.rim_guard_e2e_plaintext_attachment();


drop trigger if exists rim_guard_e2e_plaintext_voice on public.chat_voice_messages;
create trigger rim_guard_e2e_plaintext_voice
before insert or update on public.chat_voice_messages
for each row execute function private.rim_guard_e2e_plaintext_voice();

revoke all on function private.rim_chat_plaintext_media_scope_allowed(text, uuid) from public, anon, authenticated;
revoke all on function private.rim_chat_media_upload_allowed(text) from public, anon;
grant execute on function private.rim_chat_media_upload_allowed(text) to authenticated;
revoke all on function private.rim_guard_encrypted_message_write() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_attachment() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_voice() from public, anon, authenticated;

-- Supabase upsert can take the UPDATE path when an object already exists.
drop policy if exists chat_files_update_own_folder on storage.objects;
create policy chat_files_update_own_folder
on storage.objects
for update
to authenticated
using (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
)
with check (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
);

    and exists (
      select 1
      from public.conversations c
      where c.id::text = (storage.foldername(objects.name) || storage.filename(objects.name))[2]
        and public.app_is_conversation_member(c.id)
    )
  );

create or replace function private.rim_chat_media_upload_allowed(p_name text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $function$
declare
  parts text[];
  ext text;
  allow_images boolean := true;
  allow_videos boolean := true;
  v_channel_id uuid;
  v_conversation_id uuid;
  v_mode text;
begin
  if p_name is null or btrim(p_name) = '' then
    return false;
  end if;

  parts := string_to_array(p_name, '/');
  if exists (
    select 1
    from unnest(parts) as path_parts(segment)
    where segment = ''
  ) then
    return false;
  end if;

  if coalesce(array_length(parts, 1), 0) < 2 then
    return false;
  end if;

  if coalesce(parts[1], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 3 then
      return false;
    end if;

    begin
      v_channel_id := parts[2]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  if coalesce(parts[2], '') = 'channels' then
    if coalesce(array_length(parts, 1), 0) < 4 then
      return false;
    end if;

    begin
      v_channel_id := parts[3]::uuid;
    exception when others then
      return false;
    end;

    if not private.rim_chat_plaintext_media_scope_allowed('channel', v_channel_id) then
      return false;
    end if;

    ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
    if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
      select coalesce(c.images_enabled, true)
        into allow_images
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_images, true);
    elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
      select coalesce(c.videos_enabled, true)
        into allow_videos
      from public.rim_imperial_channel_controls c
      where c.channel_id = v_channel_id;
      return coalesce(allow_videos, true);
    end if;

    return true;
  end if;

  begin
    v_conversation_id := parts[2]::uuid;
  exception when others then
    -- Non-UUID second folders are personal namespaces, not conversation paths.
    return true;
  end;

  -- A conversation folder is never itself a valid file object.
  if coalesce(array_length(parts, 1), 0) < 3 then
    return false;
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    -- Only opaque .bin objects in the dedicated e2e/ namespace are allowed
    -- for a conversation whose E2E mode is required. The descriptor and content key are
    -- transported inside the Signal-authenticated message.
    if coalesce(array_length(parts, 1), 0) = 4
       and coalesce(parts[3], '') = 'e2e'
       and coalesce(parts[4], '') ~ '^[A-Za-z0-9_-]{1,90}\.bin$' then
      select coalesce(c.e2e_mode, 'off')
        into v_mode
      from public.conversations c
      where c.id = v_conversation_id
      for share;
      return found and v_mode = 'required';
    end if;
    return false;
  end if;

  ext := lower(reverse(split_part(reverse(coalesce(parts[array_length(parts, 1)], '')), '.', 1)));
  if ext in ('jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'heic') then
    select coalesce(c.images_enabled, true)
      into allow_images
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_images, true);
  elsif ext in ('mp4', 'webm', 'mov', 'm4v', '3gp', 'ogv') then
    select coalesce(c.videos_enabled, true)
      into allow_videos
    from public.rim_imperial_conversation_controls c
    where c.conversation_id = v_conversation_id;
    return coalesce(allow_videos, true);
  end if;

  -- Audio, documents and every other legacy media type are also plaintext.
  return true;
end;
$function$;

create or replace function private.rim_guard_e2e_channel_plaintext_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_channel_id uuid;
  v_old_channel_id uuid;
  v_lock_channel_id uuid;
  v_is_public boolean;
  v_e2e_mode text;
  v_old_e2e_mode text;
begin
  if tg_table_name = 'channel_poll_votes' then
    select p.channel_id into v_channel_id
    from public.channel_polls p where p.id = new.poll_id;
  elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
    select p.channel_id into v_channel_id
    from public.channel_posts p where p.id = new.post_id;
  else
    v_channel_id := new.channel_id;
  end if;

  if v_channel_id is null then
    raise exception 'e2e_channel_plaintext_parent_not_found' using errcode = '23503';
  end if;

  if tg_table_name = 'channel_post_comments' then
    if new.channel_id is distinct from v_channel_id then
      raise exception 'channel_comment_parent_mismatch' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' then
    if tg_table_name = 'channel_poll_votes' then
      select p.channel_id into v_old_channel_id
      from public.channel_polls p where p.id = old.poll_id;
    elsif tg_table_name in ('channel_reactions', 'channel_post_comments') then
      select p.channel_id into v_old_channel_id
      from public.channel_posts p where p.id = old.post_id;
    else
      v_old_channel_id := old.channel_id;
    end if;
  end if;

  -- Lock old/new channel rows in stable order. This serializes content writes
  -- with E2E mode changes and avoids opposite-direction move deadlocks.
  for v_lock_channel_id in
    select distinct ids.id
    from unnest(array[v_channel_id, v_old_channel_id]) as ids(id)
    where ids.id is not null
    order by ids.id
  loop
    perform 1 from public.channels c where c.id = v_lock_channel_id for share;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
  end loop;

  if v_old_channel_id is not null and v_old_channel_id is distinct from v_channel_id then
    select coalesce(c.e2e_mode, 'off') into v_old_e2e_mode
    from public.channels c where c.id = v_old_channel_id;
    if not found then
      raise exception 'e2e_channel_not_found' using errcode = '23503';
    end if;
    if v_old_e2e_mode <> 'off' then
      raise exception 'e2e_channel_scope_move_rejected' using errcode = '23514';
    end if;
  end if;

  select coalesce(c.is_public, false), coalesce(c.e2e_mode, 'off')
    into v_is_public, v_e2e_mode
  from public.channels c
  where c.id = v_channel_id;

  if not found then
    raise exception 'e2e_channel_not_found' using errcode = '23503';
  end if;

  if v_e2e_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_e2e_mode = 'required' then
    if v_is_public then
      raise exception 'public_channels_cannot_use_e2e' using errcode = '23514';
    end if;

    if tg_table_name = 'channel_posts' then
      if new.encryption_version is distinct from 1
         or new.encrypted_payload is null
         or coalesce(new.body, '') <> ''
         or new.image_path is not null then
        raise exception 'e2e_required_plaintext_channel_post_rejected' using errcode = '23514';
      end if;
    else
      raise exception 'e2e_required_plaintext_channel_write_rejected' using errcode = '23514';
    end if;
  elsif v_e2e_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_channel_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.is_public is false
     and new.e2e_mode = 'required'
     and coalesce(old.e2e_mode, 'off') <> 'required' then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(new.id::text, 0)
    );

    if exists (
      select 1 from public.channel_posts p
      where p.channel_id = new.id
        and (
          p.encryption_version is distinct from 1
          or p.encrypted_payload is null
          or coalesce(p.body, '') <> ''
          or p.image_path is not null
        )
    ) or exists (
      select 1 from public.channel_polls p where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_reactions r
      join public.channel_posts p on p.id = r.post_id
      where p.channel_id = new.id
    ) or exists (
      select 1 from public.channel_post_comments c where c.channel_id = new.id
    ) or exists (
      select 1 from public.channel_scheduled_posts s
      where s.channel_id = new.id and s.status = 'scheduled'
    ) then
      raise exception 'e2e_channel_has_legacy_plaintext_content'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.channel_wallpapers w where w.channel_id = new.id
    ) then
      raise exception 'e2e_channel_has_plaintext_wallpaper'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_channel_plaintext_activation on public.channels;
create trigger rim_guard_e2e_channel_plaintext_activation
before update of e2e_mode on public.channels
for each row execute function private.rim_guard_e2e_channel_plaintext_activation();

revoke all on function private.rim_guard_e2e_channel_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_encrypted_message_write()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_mode text;
  v_is_secret boolean := false;
begin
  select coalesce(c.e2e_mode, 'off'), coalesce(c.is_secret, false)
    into v_mode, v_is_secret
  from public.conversations c
  where c.id = new.conversation_id
  for share;

  if not found then
    raise exception 'conversation_not_found' using errcode = '23503';
  end if;

  if v_is_secret and v_mode <> 'required' then
    raise exception 'secret_direct_e2e_mode_invalid' using errcode = '23514';
  end if;

  if v_mode = 'pending' then
    raise exception 'e2e_scope_pending_message_rejected' using errcode = '23514';
  elsif v_mode = 'required' then
    if new.encryption_version is distinct from 1
       or new.encrypted_payload is null
       or coalesce(new.body, '') <> '' then
      raise exception 'e2e_required_plaintext_message_rejected' using errcode = '23514';
    end if;

    if new.image_path is not null
       or new.sticker_id is not null
       or new.topic_id is not null
       or new.reply_to_message_id is not null
       or new.forwarded_from_user_id is not null
       or new.forwarded_from_message_id is not null
       or coalesce(new.forwarded_hide_sender, false)
       or exists (
         select 1
         from public.chat_message_attachments a
         where a.message_id = new.id
       ) then
      raise exception 'e2e_required_plaintext_media_or_metadata_rejected' using errcode = '23514';
    end if;
  elsif v_mode <> 'off' then
    raise exception 'e2e_scope_mode_unknown' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_conversation_plaintext_activation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if new.e2e_mode = 'required'
     and old.e2e_mode is distinct from 'required' then
    if old.e2e_mode = 'pending'
       and exists (
         select 1 from public.chat_messages m
         where m.conversation_id = new.id
       ) then
      raise exception 'e2e_pending_conversation_has_legacy_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_messages m
      where m.conversation_id = new.id
        and (
          coalesce(m.body, '') <> ''
          or m.encryption_version is distinct from 1
          or m.encrypted_payload is null
          or m.image_path is not null
          or m.sticker_id is not null
          or m.topic_id is not null
          or m.reply_to_message_id is not null
          or m.forwarded_from_user_id is not null
          or m.forwarded_from_message_id is not null
          or coalesce(m.forwarded_hide_sender, false)
        )
    ) then
      raise exception 'e2e_conversation_has_legacy_plaintext_messages'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_message_attachments a
      join public.chat_messages m on m.id = a.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_attachments'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_voice_messages v
      where v.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_voice'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.message_reactions r
      join public.chat_messages m on m.id = r.message_id
      where m.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_reactions'
        using errcode = '23514';
    end if;

    if exists (
      select 1 from public.chat_polls p
      where p.conversation_id = new.id
    ) then
      raise exception 'e2e_conversation_has_plaintext_polls'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists rim_guard_e2e_conversation_plaintext_activation on public.conversations;
create trigger rim_guard_e2e_conversation_plaintext_activation
before update of e2e_mode on public.conversations
for each row execute function private.rim_guard_e2e_conversation_plaintext_activation();

revoke all on function private.rim_guard_e2e_conversation_plaintext_activation()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_message_reaction()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'e2e_message_reaction_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_message_reaction_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_message_reaction()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_rejected' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll()
  from public, anon, authenticated;

create or replace function private.rim_guard_e2e_plaintext_chat_poll_child()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select p.conversation_id into v_conversation_id
  from public.chat_polls p
  where p.id = new.poll_id
  for share;

  if not found then
    raise exception 'e2e_chat_poll_parent_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_chat_poll_child_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;
revoke all on function private.rim_guard_e2e_plaintext_chat_poll_child()
  from public, anon, authenticated;

drop trigger if exists rim_guard_e2e_plaintext_message_reactions on public.message_reactions;
create trigger rim_guard_e2e_plaintext_message_reactions
before insert or update on public.message_reactions
for each row execute function private.rim_guard_e2e_plaintext_message_reaction();

drop trigger if exists rim_guard_e2e_plaintext_chat_polls on public.chat_polls;
create trigger rim_guard_e2e_plaintext_chat_polls
before insert or update on public.chat_polls
for each row execute function private.rim_guard_e2e_plaintext_chat_poll();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_options on public.chat_poll_options;
create trigger rim_guard_e2e_plaintext_chat_poll_options
before insert or update on public.chat_poll_options
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

drop trigger if exists rim_guard_e2e_plaintext_chat_poll_votes on public.chat_poll_votes;
create trigger rim_guard_e2e_plaintext_chat_poll_votes
before insert or update on public.chat_poll_votes
for each row execute function private.rim_guard_e2e_plaintext_chat_poll_child();

create or replace function private.rim_guard_e2e_plaintext_attachment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_conversation_id uuid;
begin
  select m.conversation_id
    into v_conversation_id
  from public.chat_messages m
  where m.id = new.message_id
  for share;

  if not found then
    raise exception 'attachment_message_not_found' using errcode = '23503';
  end if;

  if not private.rim_chat_plaintext_media_scope_allowed('conversation', v_conversation_id) then
    raise exception 'e2e_plaintext_attachment_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.rim_guard_e2e_plaintext_voice()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
begin
  if not private.rim_chat_plaintext_media_scope_allowed('conversation', new.conversation_id) then
    raise exception 'e2e_plaintext_voice_rejected' using errcode = '23514';
  end if;

  return new;
end;
$function$;

-- Every channel-side plaintext write path is guarded. Only encrypted text-only
-- channel posts are supported while E2E is required; polls/reactions/comments,
-- scheduled posts and wallpapers remain disabled until their payloads are E2E.
drop trigger if exists rim_guard_e2e_channel_plaintext_posts on public.channel_posts;
create trigger rim_guard_e2e_channel_plaintext_posts
before insert or update on public.channel_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_polls on public.channel_polls;
create trigger rim_guard_e2e_channel_plaintext_polls
before insert or update on public.channel_polls
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_poll_votes on public.channel_poll_votes;
create trigger rim_guard_e2e_channel_plaintext_poll_votes
before insert or update on public.channel_poll_votes
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_reactions on public.channel_reactions;
create trigger rim_guard_e2e_channel_plaintext_reactions
before insert or update on public.channel_reactions
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_comments on public.channel_post_comments;
create trigger rim_guard_e2e_channel_plaintext_comments
before insert or update on public.channel_post_comments
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_scheduled_posts on public.channel_scheduled_posts;
create trigger rim_guard_e2e_channel_plaintext_scheduled_posts
before insert or update on public.channel_scheduled_posts
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

drop trigger if exists rim_guard_e2e_channel_plaintext_wallpapers on public.channel_wallpapers;
create trigger rim_guard_e2e_channel_plaintext_wallpapers
before insert or update on public.channel_wallpapers
for each row execute function private.rim_guard_e2e_channel_plaintext_write();

revoke all on function private.rim_guard_e2e_channel_plaintext_write()
  from public, anon, authenticated;

drop trigger if exists rim_guard_encrypted_message_write on public.chat_messages;
create trigger rim_guard_encrypted_message_write
before insert or update of
  body,
  encryption_version,
  encrypted_payload,
  conversation_id,
  image_path,
  sticker_id,
  topic_id,
  reply_to_message_id,
  forwarded_from_user_id,
  forwarded_from_message_id,
  forwarded_hide_sender
on public.chat_messages
for each row execute function private.rim_guard_encrypted_message_write();

drop trigger if exists rim_guard_e2e_plaintext_attachment on public.chat_message_attachments;
create trigger rim_guard_e2e_plaintext_attachment
before insert or update on public.chat_message_attachments
for each row execute function private.rim_guard_e2e_plaintext_attachment();


drop trigger if exists rim_guard_e2e_plaintext_voice on public.chat_voice_messages;
create trigger rim_guard_e2e_plaintext_voice
before insert or update on public.chat_voice_messages
for each row execute function private.rim_guard_e2e_plaintext_voice();

revoke all on function private.rim_chat_plaintext_media_scope_allowed(text, uuid) from public, anon, authenticated;
revoke all on function private.rim_chat_media_upload_allowed(text) from public, anon;
grant execute on function private.rim_chat_media_upload_allowed(text) to authenticated;
revoke all on function private.rim_guard_encrypted_message_write() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_attachment() from public, anon, authenticated;
revoke all on function private.rim_guard_e2e_plaintext_voice() from public, anon, authenticated;

-- Supabase upsert can take the UPDATE path when an object already exists.
drop policy if exists chat_files_update_own_folder on storage.objects;
create policy chat_files_update_own_folder
on storage.objects
for update
to authenticated
using (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
)
with check (
  bucket_id = 'chat-files'
  and (storage.foldername(name))[1] = (auth.uid())::text
  and private.rim_chat_media_upload_allowed(name)
);
