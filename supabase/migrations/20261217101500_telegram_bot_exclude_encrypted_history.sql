-- Defense in depth: /last must never return rows carrying message-level E2E markers,
-- even if conversation metadata is stale or a future writer misroutes an encrypted row.

create or replace function public.rim_telegram_bot_read_messages(
  p_telegram_user_id bigint,
  p_limit integer default 10
)
returns table(
  sender_name text,
  body text,
  created_at timestamptz,
  has_attachment boolean
)
language sql
security definer
set search_path = pg_catalog, public
as $$
  select
    coalesce(sender.display_name, 'Пользователь RIM')::text,
    coalesce(nullif(m.body, ''), case
      when m.image_path is not null then '[Изображение]'
      when exists(select 1 from public.chat_message_attachments a where a.message_id = m.id) then '[Вложение]'
      when m.sticker_id is not null then '[Стикер]'
      else '[Сообщение без текста]'
    end)::text,
    m.created_at,
    (m.image_path is not null or exists(
      select 1 from public.chat_message_attachments a where a.message_id = m.id
    ) or m.sticker_id is not null)
  from public.rim_telegram_user_links l
  join public.conversations c
    on c.id = l.selected_conversation_id
   and c.e2e_mode = 'off'
   and c.is_secret = false
  join public.conversation_members cm
    on cm.conversation_id = c.id
   and cm.user_id = l.user_id
  join public.chat_messages m
    on m.conversation_id = c.id
  left join public.profiles sender on sender.id = m.sender_id
  where l.telegram_user_id = p_telegram_user_id
    and l.is_active = true
    and m.encryption_version is null
    and m.encrypted_payload is null
  order by m.created_at desc, m.id desc
  limit least(greatest(coalesce(p_limit, 10), 1), 20);
$$;

revoke all on function public.rim_telegram_bot_read_messages(bigint, integer) from public, anon, authenticated;
grant execute on function public.rim_telegram_bot_read_messages(bigint, integer) to service_role;
