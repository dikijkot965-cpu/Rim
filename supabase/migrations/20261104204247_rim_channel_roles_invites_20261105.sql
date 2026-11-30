-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_channel_set_member_role(p_channel_id uuid,p_user_id uuid,p_role text)
returns boolean language plpgsql security definer set search_path='' as $$ declare owner_id uuid; begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 select c.owner_id into owner_id from public.channels c where c.id=p_channel_id;
 if owner_id is null or (owner_id<>auth.uid() and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin')) then raise exception 'Назначать роли может только владелец канала или суперадминистратор'; end if;
 if p_role not in ('admin','moderator','subscriber') then raise exception 'Недопустимая роль'; end if;
 if p_user_id=owner_id then raise exception 'Нельзя изменить роль владельца канала'; end if;
 update public.channel_members set role=p_role where channel_id=p_channel_id and user_id=p_user_id;
 return found;
end $$;
create or replace function public.rim_channel_create_invite(p_channel_id uuid,p_max_uses integer default null,p_expires_at timestamptz default null)
returns table(invite_id uuid,invite_code text)
language plpgsql security definer set search_path='' as $$ declare owner_id uuid; code text; iid uuid; begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 select c.owner_id into owner_id from public.channels c where c.id=p_channel_id;
 if owner_id is null or (owner_id<>auth.uid() and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin')) then raise exception 'Создавать приглашения может только владелец канала или суперадминистратор'; end if;
 if p_max_uses is not null and p_max_uses not between 1 and 100000 then raise exception 'Лимит использований должен быть от 1 до 100000'; end if;
 if p_expires_at is not null and p_expires_at<=now() then raise exception 'Срок действия должен быть в будущем'; end if;
 code:=encode(gen_random_bytes(18),'hex');
 insert into public.channel_invite_links(channel_id,created_by,invite_code,max_uses,expires_at,revoked) values(p_channel_id,auth.uid(),code,p_max_uses,p_expires_at,false) returning id into iid;
 return query select iid,code;
end $$;
create or replace function public.rim_channel_revoke_invite(p_invite_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$ declare owner_id uuid; channel_id uuid; begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 select i.channel_id,c.owner_id into channel_id,owner_id from public.channel_invite_links i join public.channels c on c.id=i.channel_id where i.id=p_invite_id;
 if channel_id is null or (owner_id<>auth.uid() and not exists(select 1 from public.app_user_roles r where r.user_id=auth.uid() and r.role='superadmin')) then raise exception 'Недостаточно прав'; end if;
 update public.channel_invite_links set revoked=true where id=p_invite_id;return found;
end $$;
create or replace function public.rim_channel_join_invite(p_code text)
returns uuid language plpgsql security definer set search_path='' as $$ declare cid uuid; iid uuid; begin
 if auth.uid() is null then raise exception 'Требуется вход'; end if;
 update public.channel_invite_links set uses_count=uses_count+1
 where invite_code=p_code and revoked=false and (expires_at is null or expires_at>now()) and (max_uses is null or uses_count<max_uses)
 returning channel_id,id into cid,iid;
 if cid is null then raise exception 'Приглашение недействительно, отозвано или исчерпало лимит'; end if;
 insert into public.channel_members(channel_id,user_id,role) values(cid,auth.uid(),'subscriber') on conflict(channel_id,user_id) do nothing;
 return cid;
end $$;
revoke all on function public.rim_channel_set_member_role(uuid,uuid,text) from public,anon;
revoke all on function public.rim_channel_create_invite(uuid,integer,timestamptz) from public,anon;
revoke all on function public.rim_channel_revoke_invite(uuid) from public,anon;
revoke all on function public.rim_channel_join_invite(text) from public,anon;
grant execute on function public.rim_channel_set_member_role(uuid,uuid,text) to authenticated;
grant execute on function public.rim_channel_create_invite(uuid,integer,timestamptz) to authenticated;
grant execute on function public.rim_channel_revoke_invite(uuid) to authenticated;
grant execute on function public.rim_channel_join_invite(text) to authenticated;
notify pgrst,'reload schema';
