-- Recovered 2026-11-30 from Supabase migration history.
-- The production migration is already applied. Executable statements were retained
-- in supabase_migrations.schema_migrations.statements; original comments/formatting
-- were not stored by Supabase and cannot be reconstructed byte-for-byte.
-- Do not manually reapply this file to production.

create or replace function public.rim_guard_channel_member_ban()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if exists(select 1 from public.channel_member_moderation m where m.channel_id=new.channel_id and m.user_id=new.user_id and m.action='ban' and (m.expires_at is null or m.expires_at>now())) then
   raise exception 'Доступ к каналу ограничен администрацией';
 end if;
 return new;
end; $$;
drop trigger if exists rim_channel_member_ban_guard on public.channel_members;
create trigger rim_channel_member_ban_guard before insert or update of role on public.channel_members for each row execute function public.rim_guard_channel_member_ban();
revoke all on function public.rim_guard_channel_member_ban() from public,anon,authenticated;
notify pgrst,'reload schema';
