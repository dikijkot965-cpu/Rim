-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_group_create_invite(p_conversation_id uuid)
returns text language plpgsql security definer set search_path='' as $$ declare code text; begin
 if auth.uid() is null or not public.rim_group_can_manage(p_conversation_id) then raise exception 'Недостаточно прав'; end if;
 code:=encode(gen_random_bytes(18),'hex');
 update public.conversations set invite_code=code where id=p_conversation_id and type='group';
 if not found then raise exception 'Группа не найдена'; end if;
 return code;
end $$;
create or replace function public.rim_group_revoke_invite(p_conversation_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not public.rim_group_can_manage(p_conversation_id) then raise exception 'Недостаточно прав'; end if;
 update public.conversations set invite_code=null where id=p_conversation_id and type='group';return found;
end $$;
create or replace function public.rim_group_join_invite(p_code text)
returns uuid language plpgsql security definer set search_path='' as $$ declare gid uuid; begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 select id into gid from public.conversations where type='group' and invite_code=p_code;
 if gid is null then raise exception 'Ссылка приглашения недействительна или отозвана'; end if;
 insert into public.conversation_members(conversation_id,user_id,role) values(gid,auth.uid(),'member') on conflict(conversation_id,user_id) do nothing;
 return gid;
end $$;
create or replace function public.rim_group_transfer_owner(p_conversation_id uuid,p_new_owner_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$ begin
 if auth.uid() is null or not exists(select 1 from public.conversations c where c.id=p_conversation_id and c.type='group' and c.created_by=auth.uid()) then raise exception 'Передать владение может только текущий владелец'; end if;
 if not exists(select 1 from public.conversation_members where conversation_id=p_conversation_id and user_id=p_new_owner_id) then raise exception 'Новый владелец должен быть участником группы'; end if;
 update public.conversations set created_by=p_new_owner_id where id=p_conversation_id;
 update public.conversation_members set role=case when user_id=p_new_owner_id then 'owner' when user_id=auth.uid() then 'admin' else role end where conversation_id=p_conversation_id;
 return true;
end $$;
revoke all on function public.rim_group_create_invite(uuid) from public,anon;
revoke all on function public.rim_group_revoke_invite(uuid) from public,anon;
revoke all on function public.rim_group_join_invite(text) from public,anon;
revoke all on function public.rim_group_transfer_owner(uuid,uuid) from public,anon;
grant execute on function public.rim_group_create_invite(uuid) to authenticated;
grant execute on function public.rim_group_revoke_invite(uuid) to authenticated;
grant execute on function public.rim_group_join_invite(text) to authenticated;
grant execute on function public.rim_group_transfer_owner(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
