create or replace function public.rim_telegram_claim_notifications(p_limit integer default 40)
returns table(id uuid,telegram_chat_id bigint,body text,sender_name text,conversation_title text)
language sql
security definer
set search_path = pg_catalog, public
as $$
  with candidates as (
    select o.id
    from public.rim_telegram_notification_outbox o
    where o.status='pending' and o.next_attempt_at<=now()
    order by o.created_at
    for update skip locked
    limit least(greatest(coalesce(p_limit,40),1),100)
  ), claimed as (
    update public.rim_telegram_notification_outbox o
      set status='processing',attempts=o.attempts+1
    from candidates c where c.id=o.id
    returning o.id,o.user_id,o.message_id,o.attempts
  )
  select cl.id,l.telegram_chat_id,m.body,
         coalesce(sender.display_name,'Пользователь RIM'),
         coalesce(nullif(c.title,''),'RIM')
  from claimed cl
  join public.rim_telegram_user_links l on l.user_id=cl.user_id and l.is_active=true and l.notifications_enabled=true
  join public.chat_messages m on m.id=cl.message_id
  join public.conversations c on c.id=m.conversation_id and c.e2e_mode='off' and c.is_secret=false
  left join public.profiles sender on sender.id=m.sender_id;
$$;
revoke all on function public.rim_telegram_claim_notifications(integer) from public, anon, authenticated;
grant execute on function public.rim_telegram_claim_notifications(integer) to service_role;