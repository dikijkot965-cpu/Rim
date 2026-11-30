-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_set_channel_discussion(p_channel_id uuid,p_conversation_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_owner uuid; v_type text; v_role text;
begin
 if auth.uid() is null then raise exception 'Необходима авторизация'; end if;
 select owner_id into v_owner from public.channels where id=p_channel_id;
 if v_owner is null then raise exception 'Канал не найден'; end if;
 select role into v_role from public.channel_members where channel_id=p_channel_id and user_id=auth.uid();
 if v_owner<>auth.uid() and coalesce(v_role,'') not in ('admin','moderator')
    and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin') then
   raise exception 'Недостаточно прав для управления каналом';
 end if;
 if p_conversation_id is not null then
   select type into v_type from public.conversations where id=p_conversation_id;
   if v_type is distinct from 'group' then raise exception 'Для обсуждения можно выбрать только групповую беседу'; end if;
   if not exists(select 1 from public.conversation_members cm where cm.conversation_id=p_conversation_id and cm.user_id=auth.uid()) then
     raise exception 'Сначала вступите в выбранную группу';
   end if;
 end if;
 update public.channels set discussion_conversation_id=p_conversation_id where id=p_channel_id;
end; $$;
revoke all on function public.rim_set_channel_discussion(uuid,uuid) from public,anon;
grant execute on function public.rim_set_channel_discussion(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
